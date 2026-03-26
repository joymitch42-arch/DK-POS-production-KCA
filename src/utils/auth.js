/**
 * Authentication utility for secure user management
 * Works in both online and offline modes
 */

import bcrypt from 'bcryptjs'
import { supabase, isOnline, isSupabaseConfigured } from '../lib/supabaseClient'
import { loadSession } from './session'
import { autoMigrateOnLogin } from './migrationUtils'

const USERS_STORAGE_KEY = 'pos-users-db'
const SALT_ROUNDS = 10
const MAX_LOGIN_ATTEMPTS = 5
const LOCKOUT_DURATION_MS = 1 * 60 * 1000 // 1 minute
const LOGIN_ATTEMPTS_KEY = 'pos-login-attempts'
const MAX_INPUT_LENGTH = 255 // Max length for text inputs to prevent abuse

/**
 * Password validation rules
 */
export const PASSWORD_RULES = {
  minLength: 8,
  requireUppercase: true,
  requireLowercase: true,
  requireNumber: true,
  requireSpecialChar: false,
  specialChars: "!@#$%^&*()_+-=[]{}|;:'\",.<>?/",
  // Pre-computed set for efficient validation
  specialCharsSet: new Set("!@#$%^&*()_+-=[]{}|;:'\",.<>?/".split(''))
}

/**
 * Validate password strength
 */
export const validatePasswordStrength = (password) => {
  const errors = []
  
  if (password.length < PASSWORD_RULES.minLength) {
    errors.push(`Password must be at least ${PASSWORD_RULES.minLength} characters long`)
  }
  
  if (PASSWORD_RULES.requireUppercase && !/[A-Z]/.test(password)) {
    errors.push("Password must contain at least one uppercase letter")
  }
  
  if (PASSWORD_RULES.requireLowercase && !/[a-z]/.test(password)) {
    errors.push("Password must contain at least one lowercase letter")
  }
  
  if (PASSWORD_RULES.requireNumber && !/[0-9]/.test(password)) {
    errors.push("Password must contain at least one number")
  }
  
  return errors
}

/**
 * Validate email format (accepts any email format)
 */
export const validateEmail = (email) => {
  // Accept any email format - just check basic structure
  if (!email || typeof email !== 'string') return false
  // Lenient regex - requires @ with at least one character before and after, and a dot in the domain
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  return emailRegex.test(email.trim())
}

/**
 * Hash password using bcrypt
 */
export const hashPassword = async (password) => {
  try {
    const salt = await bcrypt.genSalt(SALT_ROUNDS)
    const hash = await bcrypt.hash(password, salt)
    return hash
  } catch (error) {
    console.error('Error hashing password:', error)
    throw new Error('Failed to hash password')
  }
}

/**
 * Verify password against hash
 */
export const verifyPassword = async (password, hash) => {
  try {
    return await bcrypt.compare(password, hash)
  } catch (error) {
    console.error('Error verifying password:', error)
    return false
  }
}

/**
 * Check if running in Electron
 */
const isElectron = () => {
  return typeof window !== 'undefined' && window.electronAPI?.isElectron
}

/**
 * Get all users from storage (works in both web and desktop)
 */
const getUsersFromStorage = async () => {
  try {
    if (isElectron()) {
      // Desktop mode: read from file system
      const users = await window.electronAPI.readUsers()
      return Array.isArray(users) ? users : []
    } else {
      // Web mode: read from localStorage
      const stored = localStorage.getItem(USERS_STORAGE_KEY)
      if (!stored) return []
      const parsed = JSON.parse(stored)
      return Array.isArray(parsed) ? parsed : []
    }
  } catch (error) {
    console.error('Error reading users from storage:', error)
    return []
  }
}

/**
 * Save users to storage (works in both web and desktop)
 */
const saveUsersToStorage = async (users) => {
  try {
    if (isElectron()) {
      // Desktop mode: write to file system
      const result = await window.electronAPI.writeUsers(users)
      return result.success
    } else {
      // Web mode: write to localStorage
      localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users))
      return true
    }
  } catch (error) {
    console.error('Error saving users to storage:', error)
    return false
  }
}

/**
 * Initialize default admin account if no users exist
 * NOTE: Changed to NOT create default users - users must self-register as admin
 */
export const initializeDefaultUsers = async () => {
  try {
    const users = await getUsersFromStorage()
    return users
  } catch (error) {
    console.error('Error initializing users:', error)
    return []
  }
}

/**
 * Sanitize string input - strips HTML tags and trims
 */
const sanitizeInput = (input) => {
  if (typeof input !== 'string') return ''
  return input.replace(/<[^>]*>/g, '').trim().slice(0, MAX_INPUT_LENGTH)
}

/**
 * Get login attempts tracker
 */
const getLoginAttempts = () => {
  try {
    const stored = localStorage.getItem(LOGIN_ATTEMPTS_KEY)
    if (!stored) return {}
    const parsed = JSON.parse(stored)
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {}
  } catch (error) {
    return {}
  }
}

/**
 * Save login attempts tracker
 */
const saveLoginAttempts = (attempts) => {
  try {
    localStorage.setItem(LOGIN_ATTEMPTS_KEY, JSON.stringify(attempts))
  } catch (error) {
    console.error('Error saving login attempts:', error)
  }
}

/**
 * Check if account is locked out
 */
export const isAccountLockedOut = (email) => {
  const attempts = getLoginAttempts()
  const userAttempts = attempts[email]
  
  if (!userAttempts || userAttempts.count < MAX_LOGIN_ATTEMPTS) {
    return { locked: false, remainingTime: 0 }
  }
  
  const timeSinceLockout = Date.now() - userAttempts.lastAttempt
  
  if (timeSinceLockout < LOCKOUT_DURATION_MS) {
    const remainingTime = Math.ceil((LOCKOUT_DURATION_MS - timeSinceLockout) / 1000 / 60)
    return { locked: true, remainingTime }
  }
  
  // Lockout period has expired, reset attempts
  delete attempts[email]
  saveLoginAttempts(attempts)
  return { locked: false, remainingTime: 0 }
}

/**
 * Record failed login attempt
 */
const recordFailedAttempt = (email) => {
  const attempts = getLoginAttempts()
  
  if (!attempts[email]) {
    attempts[email] = { count: 1, lastAttempt: Date.now() }
  } else {
    attempts[email].count += 1
    attempts[email].lastAttempt = Date.now()
  }
  
  saveLoginAttempts(attempts)
  
  return {
    attemptsRemaining: Math.max(0, MAX_LOGIN_ATTEMPTS - attempts[email].count),
    isLockedOut: attempts[email].count >= MAX_LOGIN_ATTEMPTS
  }
}

/**
 * Reset login attempts on successful login
 */
const resetLoginAttempts = (email) => {
  const attempts = getLoginAttempts()
  delete attempts[email]
  saveLoginAttempts(attempts)
}

/**
 * Authenticate user with email and password
 * CHECKS SUPABASE FIRST, then falls back to local storage for offline mode
 */
export const authenticateUser = async (email, password) => {
  try {
    // Validate inputs
    if (!email || !password) {
      return { success: false, error: 'Email and password are required' }
    }
    
    // Enforce input length limits
    if (email.length > MAX_INPUT_LENGTH || password.length > MAX_INPUT_LENGTH) {
      return { success: false, error: 'Input exceeds maximum allowed length' }
    }
    
    // Sanitize email
    const sanitizedEmail = sanitizeInput(email).toLowerCase()
    
    if (!validateEmail(sanitizedEmail)) {
      return { success: false, error: 'Invalid email format' }
    }
    
    // Check if account is locked (after sanitization to use canonical email)
    const lockStatus = isAccountLockedOut(sanitizedEmail)
    if (lockStatus.locked) {
      return {
        success: false,
        error: `Account temporarily locked. Try again in ${lockStatus.remainingTime} minutes.`,
        isLockedOut: true
      }
    }
    
    // STEP 1: Try Supabase FIRST (primary source of truth)
    if (isSupabaseConfigured() && isOnline()) {
      try {
        console.log('🔐 Attempting Supabase login for:', sanitizedEmail)
        
        // Find user in Supabase by email (use maybeSingle to avoid 406 on no results)
        const { data: supabaseUser, error: fetchError } = await supabase
          .from('users')
          .select('id,email,password_hash,name,role,phone,phone_number,is_active,admin_id,created_by,branch_id,is_super_admin,subscription_tier,max_branches,has_realtime_access,has_unlimited_branches,realtime_enabled_at,subscription_notes,created_at,updated_at,deleted_at')
          .eq('email', sanitizedEmail)
          .is('deleted_at', null)
          .maybeSingle()
        
        // Check for RLS/permission errors
        if (fetchError) {
          // 406 = RLS policy blocking, 42501 = permission denied
          if (fetchError.code === '406' || fetchError.code === '42501' || fetchError.message?.includes('406')) {
            console.error('❌ Supabase RLS Policy Error:', fetchError)
            console.error('💡 Fix: Run fix-rls-policy.sql in Supabase SQL Editor')
            // Fall through to local storage
          } else if (fetchError.code !== 'PGRST116') {
            console.warn('Supabase query error:', fetchError)
          }
        }
        
        if (supabaseUser) {
          // CHECK IF ACCOUNT IS BLOCKED
          if (supabaseUser.is_blocked) {
            const blockType = supabaseUser.block_type || 'permanent'
            const reason = supabaseUser.blocked_reason || 'Account suspended'
            
            if (blockType === 'temporary' && supabaseUser.blocked_until) {
              const blockedUntil = new Date(supabaseUser.blocked_until)
              if (blockedUntil > new Date()) {
                const remainingDays = Math.ceil((blockedUntil - new Date()) / (1000 * 60 * 60 *24))
                return {
                  success: false,
                  error: `Account temporarily blocked. ${reason}. Unblock in ${remainingDays} day(s).`
                }
              }
              // Block has expired - auto-unblock
              await supabase.rpc('auto_unblock_expired_blocks')
            } else {
              // Permanent block
              return {
                success: false,
                error: `Account permanently blocked. ${reason}. Contact support.`
              }
            }
          }
          
          // CHECK IF ACCOUNT IS DEACTIVATED
          if (supabaseUser.is_active === false) {
            return { success: false, error: 'Account is deactivated. Contact administrator.' }
          }
          
          // Verify password against stored hash
          const isPasswordValid = await verifyPassword(password, supabaseUser.password_hash)
          
          if (isPasswordValid) {
            console.log('✅ Supabase login successful')
            resetLoginAttempts(sanitizedEmail)
            
            // CRITICAL: Always fetch latest subscription data from Supabase
            // This ensures session has up-to-date subscription info after admin upgrades
            console.log('🔄 Fetching latest subscription data from Supabase...')
            const { data: freshUserData, error: refreshError } = await supabase
              .from('users')
              .select('id,email,name,role,phone,phone_number,is_active,admin_id,created_by,branch_id,is_super_admin,subscription_tier,max_branches,has_realtime_access,has_unlimited_branches,realtime_enabled_at,subscription_notes')
              .eq('id', supabaseUser.id)
              .single()

            if (refreshError) {
              console.warn('⚠️ Could not refresh subscription data:', refreshError.message)
              // Continue with existing data
            } else if (freshUserData) {
              // Merge fresh subscription data
              console.log('✅ Subscription data refreshed from Supabase:', {
                has_realtime_access: freshUserData.has_realtime_access,
                subscription_tier: freshUserData.subscription_tier
              })
              
              supabaseUser.is_super_admin = freshUserData.is_super_admin
              supabaseUser.subscription_tier = freshUserData.subscription_tier
              supabaseUser.max_branches = freshUserData.max_branches
              supabaseUser.has_realtime_access = freshUserData.has_realtime_access
              supabaseUser.has_unlimited_branches = freshUserData.has_unlimited_branches
              supabaseUser.realtime_enabled_at = freshUserData.realtime_enabled_at
              supabaseUser.subscription_notes = freshUserData.subscription_notes
              supabaseUser.phone = freshUserData.phone
              supabaseUser.phone_number = freshUserData.phone_number
            }
            
            // Cache user to local storage for offline access
            const userForCache = {
              id: supabaseUser.id,
              email: supabaseUser.email,
              passwordHash: supabaseUser.password_hash,
              role: supabaseUser.role,
              name: supabaseUser.name,
              createdBy: supabaseUser.created_by,
              branchId: supabaseUser.branch_id || null,
              permissions: getDefaultPermissions(supabaseUser.role),
              isActive: supabaseUser.is_active !== false,
              createdAt: supabaseUser.created_at
            }
            
            // Update local storage cache
            const localUsers = await getUsersFromStorage()
            const existingIndex = localUsers.findIndex(u => u.email === sanitizedEmail)
            if (existingIndex >= 0) {
              localUsers[existingIndex] = userForCache
            } else {
              localUsers.push(userForCache)
            }
            await saveUsersToStorage(localUsers)
            
            // CRITICAL: Auto-migrate data if user has premium but data not yet synced
            // Run asynchronously to not block login
            if (supabaseUser.role === 'admin' && 
                supabaseUser.has_realtime_access && 
                !supabaseUser.data_migrated_at) {
              console.log('🔍 Premium admin detected - checking for data migration...');
              setTimeout(async () => {
                try {
                  await autoMigrateOnLogin(supabaseUser.id, true);
                } catch (migrationError) {
                  console.warn('⚠️ Auto-migration error:', migrationError);
                }
              }, 2000); // 2 second delay to let UI settle
            }
            
            return {
              success: true,
              user: {
                id: supabaseUser.id,
                email: supabaseUser.email,
                role: supabaseUser.role,
                name: supabaseUser.name,
                phone: supabaseUser.phone || null,
                phone_number: supabaseUser.phone_number || supabaseUser.phone || null,
                admin_id: supabaseUser.admin_id,
                createdBy: supabaseUser.created_by,
                branchId: supabaseUser.branch_id || null,
                permissions: getDefaultPermissions(supabaseUser.role),
                // Subscription fields
                is_super_admin: supabaseUser.is_super_admin || false,
                subscription_tier: supabaseUser.subscription_tier || 'standard',
                max_branches: supabaseUser.max_branches || 2,
                has_realtime_access: supabaseUser.has_realtime_access || false,
                has_unlimited_branches: supabaseUser.has_unlimited_branches || false,
                realtime_enabled_at: supabaseUser.realtime_enabled_at,
                subscription_notes: supabaseUser.subscription_notes,
              }
            }
          } else {
            // Password wrong - record failed attempt
            const attemptResult = recordFailedAttempt(sanitizedEmail)
            return {
              success: false,
              error: 'Invalid email or password',
              attemptsRemaining: attemptResult.attemptsRemaining,
              isLockedOut: attemptResult.isLockedOut
            }
          }
        }
        
        // User not found in Supabase - check if error is "no rows" (PGRST116)
        if (fetchError && fetchError.code !== 'PGRST116') {
          console.warn('Supabase query error:', fetchError)
        }
        
      } catch (supabaseError) {
        console.warn('⚠️ Supabase login failed, trying local storage:', supabaseError.message)
      }
    }
    
    // STEP 2: Fallback to local storage (offline mode)
    console.log('🔐 Attempting local storage login for:', sanitizedEmail)
    const users = await getUsersFromStorage()
    const user = users.find(u => u.email === sanitizedEmail)
    
    if (!user) {
      const attemptResult = recordFailedAttempt(sanitizedEmail)
      return {
        success: false,
        error: 'Invalid email or password',
        attemptsRemaining: attemptResult.attemptsRemaining
      }
    }
    
    // Check if user is active
    if (user.isActive === false) {
      return { success: false, error: 'Account is deactivated. Contact administrator.' }
    }
    
    // CHECK IF ACCOUNT IS BLOCKED (check local cache first, then Supabase if online)
    if (user.is_blocked || user.isBlocked) {
      const blockType = user.block_type || user.blockType || 'permanent'
      const reason = user.blocked_reason || user.blockedReason || 'Account suspended'
      
      if (blockType === 'temporary') {
        const blockedUntil = user.blocked_until || user.blockedUntil
        if (blockedUntil && new Date(blockedUntil) > new Date()) {
          const remainingDays = Math.ceil((new Date(blockedUntil) - new Date()) / (1000 * 60 * 60 * 24))
          return {
            success: false,
            error: `Account temporarily blocked. ${reason}. Unblock in ${remainingDays} day(s).`
          }
        }
      } else {
        return {
          success: false,
          error: `Account permanently blocked. ${reason}. Contact support.`
        }
      }
    }
    
    // Verify password
    const isPasswordValid = await verifyPassword(password, user.passwordHash)
    
    if (!isPasswordValid) {
      const attemptResult = recordFailedAttempt(sanitizedEmail)
      return {
        success: false,
        error: 'Invalid email or password',
        attemptsRemaining: attemptResult.attemptsRemaining,
        isLockedOut: attemptResult.isLockedOut
      }
    }
    
    // Successful authentication - reset attempts
    resetLoginAttempts(sanitizedEmail)
    console.log('✅ Local storage login successful (offline mode)')
    
    // Return user data (without password hash)
    return {
      success: true,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
        createdBy: user.createdBy,
        branchId: user.branchId || user.branch_id || null,
        permissions: user.permissions || getDefaultPermissions(user.role),
        // Include subscription fields from local storage
        is_super_admin: user.is_super_admin || user.isSuperAdmin || false,
        subscription_tier: user.subscription_tier || user.subscriptionTier || 'standard',
        max_branches: user.max_branches || user.maxBranches || 2,
        has_realtime_access: user.has_realtime_access || user.hasRealtimeAccess || false,
        has_unlimited_branches: user.has_unlimited_branches || user.hasUnlimitedBranches || false,
        realtime_enabled_at: user.realtime_enabled_at || user.realtimeEnabledAt,
        subscription_notes: user.subscription_notes || user.subscriptionNotes,
      },
      offline: true
    }
  } catch (error) {
    console.error('Authentication error:', error)
    return { success: false, error: 'Authentication failed. Please try again.' }
  }
}

/**
 * Get default permissions for a role
 */
export const getDefaultPermissions = (role) => {
  if (role === 'admin') {
    return {
      can_create_purchase_orders: true,
      can_receive_goods: true,
      can_view_expenses: true,
      can_view_suppliers: true,
      can_export_reports: true,
      can_manage_branches: true,
      can_manage_users: true,
    }
  }
  if (role === 'manager') {
    return {
      can_create_purchase_orders: true,
      can_receive_goods: true,
      can_view_expenses: true,
      can_view_suppliers: true,
      can_export_reports: true,
      can_manage_users: true,
    }
  }
  // Cashier default
  return {
    can_create_purchase_orders: false,
    can_receive_goods: false,
    can_view_expenses: true,
    can_view_suppliers: true,
    can_export_reports: true,
  }
}

/**
 * Register new user
 * @param {string} name - User's full name
 * @param {string} email - User's email
 * @param {string} password - User's password
 * @param {string} role - User's role (admin, manager, cashier)
 * @param {number} createdBy - ID of the admin who created this user (optional, for user hierarchy)
 * @param {string} branchId - UUID of the branch this user belongs to (required for manager/cashier)
 * @param {object} permissions - Custom permissions for cashier role
 */
export const registerUser = async (name, email, password, role, createdBy = null, branchId = null, permissions = null) => {
  try {
    // Sanitize and validate inputs
    const sanitizedName = sanitizeInput(name)
    const sanitizedEmail = sanitizeInput(email).toLowerCase()
    const sanitizedRole = sanitizeInput(role).toLowerCase()
    
    if (!sanitizedName || !sanitizedEmail || !password || !sanitizedRole) {
      return { success: false, error: 'All fields are required' }
    }
    
    // Enforce input length limits
    if (password.length > MAX_INPUT_LENGTH) {
      return { success: false, error: 'Password exceeds maximum allowed length' }
    }
    
    if (!validateEmail(sanitizedEmail)) {
      return { success: false, error: 'Please enter a valid email address' }
    }
    
    // Validate password strength
    const passwordErrors = validatePasswordStrength(password)
    if (passwordErrors.length > 0) {
      return { success: false, error: passwordErrors[0] }
    }
    
    // Validate role (case-insensitive)
    if (!['admin', 'cashier', 'manager'].includes(sanitizedRole)) {
      return { success: false, error: 'Invalid role' }
    }
    
    // CRITICAL: Managers and cashiers MUST have a branch assigned for data isolation
    if ((sanitizedRole === 'cashier' || sanitizedRole === 'manager') && !branchId) {
      return { success: false, error: `${sanitizedRole.charAt(0).toUpperCase() + sanitizedRole.slice(1)}s must be assigned to a branch` }
    }
    
    // Security: Prevent cashier/manager self-registration
    // Cashier and manager accounts can only be created by admins
    // Admin accounts can self-register (no createdBy means self-registration)
    const users = await getUsersFromStorage()
    if ((sanitizedRole === 'cashier' || sanitizedRole === 'manager') && !createdBy) {
      return { success: false, error: 'Cashier and manager accounts can only be created by administrators' }
    }
    
    // Check if user already exists
    if (users.find(u => u.email === sanitizedEmail)) {
      return { success: false, error: 'User with this email already exists' }
    }
    
    // Hash password
    const passwordHash = await hashPassword(password)
    
    // Generate UUID for user ID (Supabase expects UUID format)
    const newUserId = crypto.randomUUID()
    
    // Get default permissions for the role or use provided permissions
    const userPermissions = permissions || getDefaultPermissions(sanitizedRole)
    
    const createdAt = new Date().toISOString()
    
    // Determine admin_id for multi-tenant isolation
    let adminId
    if (sanitizedRole === 'admin' && !createdBy) {
      // Self-registering admin - they are their own admin
      adminId = newUserId
    } else if (createdBy) {
      // User created by an admin - find the creator
      const creator = users.find(u => u.id === createdBy)
      if (creator) {
        // If creator is admin, use their ID; otherwise use their admin_id
        adminId = creator.role === 'admin' ? creator.id : (creator.adminId || createdBy)
      } else {
        // Fallback: use createdBy as admin_id
        adminId = createdBy
      }
    } else {
      // Fallback for edge cases
      adminId = newUserId
    }
    
    // CHECK SUBSCRIPTION TIER: Standard users should NOT use Supabase (save database space)
    const session = loadSession()
    const creatorHasRealtimeAccess = session?.user?.has_realtime_access || false
    const isStandardTier = !creatorHasRealtimeAccess
    
    // Check if this is the FIRST user (bootstrap super admin)
    let isFirstUser = false
    if (!createdBy && sanitizedRole === 'admin') {
      // Count existing admins in Supabase
      if (isSupabaseConfigured() && isOnline()) {
        try {
          const { count } = await supabase
            .from('users')
            .select('id', { count: 'exact', head: true })
            .eq('role', 'admin')
            .is('deleted_at', null)
          
          isFirstUser = (count === 0)
          if (isFirstUser) {
            console.log('🎉 FIRST ADMIN - Auto-promoting to Super Admin!')
          }
        } catch (err) {
          console.warn('Could not check user count:', err)
        }
      }
    }
    
    // Inherit subscription fields from creator (admin)
    // Managers and cashiers get the same subscription tier as their admin
    const inheritedSubscriptionFields = {
      is_super_admin: isFirstUser, // First admin is automatically super admin
      subscription_tier: isFirstUser ? 'premium' : (session?.user?.subscription_tier || 'standard'),
      max_branches: isFirstUser ? 999 : (session?.user?.max_branches || 2),
      has_realtime_access: isFirstUser ? true : creatorHasRealtimeAccess,
      has_unlimited_branches: isFirstUser ? true : (session?.user?.has_unlimited_branches || false),
      realtime_enabled_at: isFirstUser ? new Date().toISOString() : (creatorHasRealtimeAccess ? session?.user?.realtime_enabled_at : null),
      subscription_notes: isFirstUser ? 'Bootstrap super admin - first user' : (session?.user?.subscription_notes || null),
    }
    
    // STEP 1: Try Supabase FIRST (primary source) - ALL users (both Standard and Premium)
    // Note: Tier only affects BUSINESS DATA storage, not user account storage
    if (isSupabaseConfigured() && isOnline()) {
      try {
        console.log('🔐 Attempting Supabase registration')
        
        // Check if email already exists in Supabase
        const { data: existingUser, error: checkError } = await supabase
          .from('users')
          .select('id')
          .eq('email', sanitizedEmail)
          .is('deleted_at', null)
          .maybeSingle()
        
        // Log any check errors but continue - they might be RLS related
        if (checkError) {
          console.warn('⚠️ Error checking existing user (continuing):', checkError.message)
        }
        
        if (existingUser) {
          return { success: false, error: 'User with this email already exists' }
        }
        
        // Insert into Supabase
        // For self-registration, send admin_id as empty string to pass RLS policy
        // Then update it to the user's own ID
        const insertData = {
          id: newUserId,
          email: sanitizedEmail,
          password_hash: passwordHash,
          role: sanitizedRole,
          name: sanitizedName,
          phone: null,
          branch_id: branchId || null, // Required for managers/cashiers
          admin_id: (sanitizedRole === 'admin' && !createdBy) ? '' : adminId, // Empty for self-registration
          is_active: true,
          created_at: createdAt,
          updated_at: createdAt,
          created_by: createdBy || null,
          ...inheritedSubscriptionFields, // CRITICAL: Include subscription fields (is_super_admin, tier, etc.)
        }
        
        const { data: supabaseUser, error: supabaseError } = await supabase
          .from('users')
          .insert(insertData)
          .select('id,email,name,role,is_active,admin_id,created_by,branch_id,is_super_admin,subscription_tier,max_branches,has_realtime_access,has_unlimited_branches,realtime_enabled_at,subscription_notes,created_at,updated_at,deleted_at')
          .single()
        
        // If self-registration succeeded, update admin_id to user's own ID
        if (!supabaseError && sanitizedRole === 'admin' && !createdBy) {
          const { error: updateError } = await supabase
            .from('users')
            .update({ admin_id: newUserId })
            .eq('id', newUserId)
          
          if (updateError) {
            console.warn('⚠️ Failed to update admin_id after registration:', updateError.message)
          } else {
            console.log('✅ Updated admin_id to user\'s own ID')
          }
        }
        
        if (supabaseError) {
          console.error('❌ Supabase registration error:')
          console.error('Full error object:', JSON.stringify(supabaseError, null, 2))
          console.error('Error message:', supabaseError?.message || 'No message')
          console.error('Error code:', supabaseError?.code || 'No code')
          console.error('Error details:', supabaseError?.details || 'No details')
          console.error('Error hint:', supabaseError?.hint || 'No hint')
          
          // Check for common errors
          if (supabaseError.code === 'PGRST301') {
            console.error('💡 RLS Policy Error: Admin user cannot insert into users table')
            console.error('💡 Solution: Run the fix-rls-policy.sql script in Supabase SQL Editor')
          } else if (supabaseError.code === '42501') {
            console.error('💡 Permission denied - Check RLS policies')
          } else if (supabaseError.message?.includes('violates')) {
            console.error('💡 Constraint violation - Check required fields and data types')
          }
          
          console.warn('⚠️ Falling back to local storage')
          // Continue to try local storage - don't return here
        } else {
          console.log('✅ User registered in Supabase')
          
          // Also save to local storage for offline access
          const newUser = {
            id: newUserId,
            email: sanitizedEmail,
            passwordHash,
            role: sanitizedRole,
            name: sanitizedName,
            createdAt,
            isActive: true,
            createdBy,
            adminId,
            branchId,
            permissions: userPermissions,
          }
          users.push(newUser)
          await saveUsersToStorage(users)
          
          return {
            success: true,
            user: {
              id: newUserId,
              email: sanitizedEmail,
              role: sanitizedRole,
              name: sanitizedName,
              createdBy,
              branchId,
              permissions: userPermissions,
            }
          }
        }
      } catch (supabaseError) {
        console.warn('⚠️ Supabase registration failed:', supabaseError.message)
        // Continue to local storage fallback
      }
    }
    
    // STEP 2: Fallback to local storage only (offline mode)
    console.log('🔐 Registering user in local storage (offline mode)')
    
    // Create new user for local storage
    const newUser = {
      id: newUserId,
      email: sanitizedEmail,
      passwordHash,
      role: sanitizedRole,
      name: sanitizedName,
      createdAt,
      isActive: true,
      createdBy,
      adminId,
      branchId,
      permissions: userPermissions,
      pendingSync: true, // Mark for later sync to Supabase
      ...inheritedSubscriptionFields, // Ensure all subscription fields are present
    }
    
    // Add user to storage
    users.push(newUser)
    await saveUsersToStorage(users)
    console.log('✅ User registered locally (will sync when online)')
    
    return {
      success: true,
      user: {
        id: newUser.id,
        email: newUser.email,
        role: newUser.role,
        name: newUser.name,
        createdBy: newUser.createdBy,
        branchId: newUser.branchId,
        permissions: newUser.permissions,
      },
      offline: true
    }
  } catch (error) {
    return { success: false, error: 'Registration failed. Please try again.' }
  }
}

/**
 * Get the admin ID for data storage
 * - For admins: returns their own ID
 * - For managers/cashiers: returns their creator's ID (the admin who created them)
 * - For self-registered users (createdBy: null): returns their own ID
 * @param {object} user - The user object with id, role, and createdBy fields
 * @returns {number} The admin ID to use for data storage
 */
export const getAdminIdForStorage = (user) => {
  if (!user || !user.id) {
    return null
  }
  
  // If user is an admin, use their own ID
  if (user.role === 'admin') {
    return user.id
  }
  
  // For managers/cashiers, use their creator's ID (if they were created by an admin)
  // If createdBy is null (self-registered), use their own ID for backwards compatibility
  return user.createdBy || user.id
}

/**
 * Refresh user session from Supabase
 * Fetches latest user data and updates localStorage session
 * @param {string} userId - User ID to refresh
 * @returns {Promise<object|null>} Updated user object or null if failed
 */
export const refreshUserSession = async (userId) => {
  if (!userId) return null
  
  try {
    // Only refresh from Supabase if online and configured
    if (!isSupabaseConfigured() || !isOnline()) {
      console.log('⚠️ Offline - cannot refresh session from Supabase')
      return null
    }
    
    // Fetch latest user data from Supabase
    const { data: freshUser, error } = await supabase
      .from('users')
      .select('id,email,name,role,phone,phone_number,is_active,admin_id,created_by,branch_id,is_super_admin,subscription_tier,max_branches,has_realtime_access,has_unlimited_branches,realtime_enabled_at,subscription_notes,created_at,updated_at,deleted_at')
      .eq('id', userId)
      .is('deleted_at', null)
      .single()
    
    if (error || !freshUser) {
      console.error('❌ Failed to refresh user session:', error?.message)
      return null
    }
    
    // Transform to camelCase for consistency with local storage
    const userObject = {
      id: freshUser.id,
      email: freshUser.email,
      name: freshUser.name,
      phone: freshUser.phone || null,
      phone_number: freshUser.phone_number || freshUser.phone || null,
      role: freshUser.role,
      isActive: freshUser.is_active,
      admin_id: freshUser.admin_id,
      createdBy: freshUser.created_by,
      branchId: freshUser.branch_id,
      is_super_admin: freshUser.is_super_admin,
      subscription_tier: freshUser.subscription_tier,
      max_branches: freshUser.max_branches,
      has_realtime_access: freshUser.has_realtime_access,
      has_unlimited_branches: freshUser.has_unlimited_branches,
      realtime_enabled_at: freshUser.realtime_enabled_at,
      subscription_notes: freshUser.subscription_notes,
      permissions: getDefaultPermissions(freshUser.role)
    }
    
    // Update session in localStorage
    const session = loadSession()
    if (session) {
      session.user = userObject
      session.timestamp = new Date().toISOString()
      localStorage.setItem('pos-user-session', JSON.stringify(session))
      console.log('✅ Session refreshed from Supabase')
    }
    
    return userObject
  } catch (error) {
    console.error('❌ Error refreshing session:', error)
    return null
  }
}

/**
 * Cascade subscription changes from admin to all their users
 * When an admin's subscription changes, update all cashiers/managers under them
 * @param {string} adminId - The admin whose subscription changed
 * @param {object} subscriptionData - The new subscription settings
 * @returns {Promise<object>} Result with success status and updated count
 */
export const cascadeSubscriptionUpdate = async (adminId, subscriptionData) => {
  try {
    if (!adminId) {
      return { success: false, error: 'Admin ID required' }
    }

    // Prepare subscription fields to cascade (exclude phone and notes)
    const cascadeFields = {
      has_realtime_access: subscriptionData.has_realtime_access,
      has_unlimited_branches: subscriptionData.has_unlimited_branches,
      max_branches: subscriptionData.max_branches,
      subscription_tier: subscriptionData.subscription_tier,
      realtime_enabled_at: subscriptionData.realtime_enabled_at,
      realtime_disabled_at: subscriptionData.realtime_disabled_at,
    }

    // Filter out null/undefined fields (but keep explicit null for clearing fields)
    Object.keys(cascadeFields).forEach(key => 
      cascadeFields[key] === undefined && delete cascadeFields[key]
    )
    
    // Detect if this is a downgrade (has_realtime_access: false)
    const isDowngrade = subscriptionData.has_realtime_access === false
    
    if (isDowngrade) {
      console.log('⚠️ Downgrade detected - will disable real-time access for all users under this admin')
    }

    console.log('📤 Cascading subscription update:', { 
      adminId: adminId.substring(0, 8), 
      cascadeFields,
      isDowngrade 
    })

    // Update all users where admin_id = adminId (excludes the admin themselves)
    const { data, error } = await supabase
      .from('users')
      .update(cascadeFields)
      .eq('admin_id', adminId)
      .neq('id', adminId)

    if (error) {
      console.error('❌ Cascade update failed:', error)
      return { success: false, error: error.message }
    }

    // Count how many users were updated
    const { count } = await supabase
      .from('users')
      .select('id', { count: 'exact', head: true })
      .eq('admin_id', adminId)
      .neq('id', adminId)

    console.log(`✅ Cascade update successful: ${count || 0} users updated`)

    return { success: true, updatedCount: count || 0 }
  } catch (error) {
    console.error('❌ Error cascading subscription:', error)
    return { success: false, error: error.message }
  }
}

/**
 * Get all users (admin only)
 * Fetches from both local storage and Supabase when online
 * @param {string} adminId - Admin ID to filter users created by this admin
 * @returns {Promise<Array>} List of users (filtered if adminId provided)
 */
export const getAllUsers = async (adminId = null) => {
  let users = await getUsersFromStorage()
  
  // If online and Supabase is configured, also fetch from Supabase
  if (isOnline() && isSupabaseConfigured()) {
    try {
      // Fetch all users for this admin from Supabase (admin themselves + all users in their account)
      const { data: supabaseUsers, error } = await supabase
        .from('users')
        .select('id,email,name,role,is_active,admin_id,created_by,branch_id,created_at,updated_at,deleted_at')
        .or(`id.eq.${adminId},admin_id.eq.${adminId}`)
      
      if (!error && supabaseUsers && supabaseUsers.length > 0) {
        // Merge Supabase users with local users
        const supabaseUserIds = new Set(supabaseUsers.map(u => u.id))
        
        // Transform Supabase users to match local format, preserving permissions from localStorage
        const transformedSupabaseUsers = supabaseUsers.map(u => {
          // Find matching user in localStorage to preserve custom permissions
          const localUser = users.find(local => local.id === u.id)
          
          return {
            id: u.id,
            email: u.email,
            role: u.role,
            name: u.name,
            isActive: u.is_active !== false,
            createdAt: u.created_at,
            createdBy: u.created_by,
            branchId: u.branch_id || null,
            permissions: localUser?.permissions || getDefaultPermissions(u.role) // Preserve localStorage permissions
          }
        })
        
        // Add local-only users that aren't in Supabase
        const localOnlyUsers = users.filter(u => !supabaseUserIds.has(u.id))
        users = [...transformedSupabaseUsers, ...localOnlyUsers]
      }
    } catch (err) {
      console.error('Error fetching users from Supabase:', err)
      // Fall back to local storage only
    }
  }
  
  // If adminId is provided, filter to show only users created by this admin
  // and the admin themselves
  let filteredUsers = users
  if (adminId !== null) {
    filteredUsers = users.filter(user => 
      user.id === adminId || // Include the admin themselves
      user.createdBy === adminId // Include only users created by this admin
    )
  }
  
  return filteredUsers.map(user => ({
    id: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
    isActive: user.isActive,
    createdAt: user.createdAt,
    createdBy: user.createdBy,
    branchId: user.branchId,
    permissions: user.permissions
  }))
}

/**
 * Update user password
 * If oldPassword is empty string, skip verification (admin override)
 */
export const updateUserPassword = async (email, oldPassword, newPassword) => {
  try {
    if (!email || !newPassword) {
      return { success: false, error: 'Email and new password are required' }
    }
    
    const users = await getUsersFromStorage()
    const userIndex = users.findIndex(u => u.email.toLowerCase() === email.toLowerCase())
    
    if (userIndex === -1) {
      return { success: false, error: 'User not found' }
    }
    
    // Verify old password only if provided and non-empty (allows admin to reset without old password)
    if (oldPassword && typeof oldPassword === 'string' && oldPassword.length > 0) {
      const isOldPasswordValid = await verifyPassword(oldPassword, users[userIndex].passwordHash)
      if (!isOldPasswordValid) {
        return { success: false, error: 'Current password is incorrect' }
      }
    }
    
    // Validate new password
    const passwordErrors = validatePasswordStrength(newPassword)
    if (passwordErrors.length > 0) {
      return { success: false, error: passwordErrors[0] }
    }
    
    // Hash new password
    const newPasswordHash = await hashPassword(newPassword)
    users[userIndex].passwordHash = newPasswordHash
    users[userIndex].passwordChangedAt = new Date().toISOString()
    
    await saveUsersToStorage(users)
    
    return { success: true, message: 'Password updated successfully' }
  } catch (error) {
    return { success: false, error: 'Failed to update password' }
  }
}

/**
 * Deactivate user account (admin only)
 * This completely removes the user from the system
 */
export const deactivateUser = async (userId, adminEmail) => {
  try {
    const users = await getUsersFromStorage()
    const admin = users.find(u => u.email.toLowerCase() === adminEmail.toLowerCase())
    
    if (!admin || admin.role !== 'admin') {
      return { success: false, error: 'Unauthorized' }
    }
    
    const userIndex = users.findIndex(u => u.id === userId)
    
    if (userIndex === -1) {
      return { success: false, error: 'User not found' }
    }
    
    if (users[userIndex].email.toLowerCase() === adminEmail.toLowerCase()) {
      return { success: false, error: 'Cannot delete your own account' }
    }
    
    // Soft-delete: mark as inactive with audit trail instead of permanent removal
    users[userIndex].isActive = false
    users[userIndex].deactivatedAt = new Date().toISOString()
    users[userIndex].deactivatedBy = admin.id
    await saveUsersToStorage(users)
    
    return { success: true, message: 'User deactivated successfully' }
  } catch (error) {
    return { success: false, error: 'Failed to deactivate user' }
  }
}

/**
 * Delete a user (admin or manager)
 * @param {string} userId - The ID of the user to delete
 * @param {string} adminId - The admin ID (used for Supabase and authorization)
 */
export const deleteUser = async (userId, adminId) => {
  try {
    if (!userId) {
      return { success: false, error: 'User ID is required' }
    }

    // Get current session to check permissions
    const session = loadSession()
    const currentUser = session?.user
    
    if (!currentUser) {
      return { success: false, error: 'Unauthorized: No active session' }
    }

    const isCurrentUserSuperAdmin = currentUser.is_super_admin === true

    // First, try to find user in local storage
    const users = await getUsersFromStorage()
    let userIndex = users.findIndex(u => u.id === userId)
    let userToDelete = userIndex !== -1 ? users[userIndex] : null
    
    // If not found in local storage and user is super admin, fetch from Supabase
    if (!userToDelete && isCurrentUserSuperAdmin) {
      try {
        const { data, error } = await supabase
          .from('users')
          .select('*')
          .eq('id', userId)
          .single()
        
        if (!error && data) {
          userToDelete = data
          console.log('📡 User fetched from Supabase:', userToDelete.name)
        }
      } catch (err) {
        console.warn('Could not fetch user from Supabase:', err)
      }
    }
    
    // If still not found, return error
    if (!userToDelete) {
      return { success: false, error: 'User not found' }
    }

    // Permission checks
    const isCurrentUserAdmin = currentUser.role === 'admin'
    const isCurrentUserManager = currentUser.role === 'manager'
    const hasManageUsersPermission = currentUser.permissions?.can_manage_users === true

    // SPECIAL CASE: Deleting an admin (cascade delete entire organization)
    const isDeletingAdmin = userToDelete.role === 'admin'

    if (isDeletingAdmin) {
      // Only super admins can delete other admins
      if (!isCurrentUserSuperAdmin) {
        return { success: false, error: 'Only super admins can delete admin users' }
      }
      
      // Prevent self-deletion of super admin
      if (userToDelete.id === currentUser.id) {
        return { success: false, error: 'Cannot delete your own super admin account' }
      }

      // Cascade delete from Supabase (super admins always have realtime access)
      if (isOnline()) {
        try {
          console.log(`🗑️ Cascade deleting admin ${userToDelete.name} (${userId}) and ALL their data...`)
          
          // Call the cascade delete function
          const { data, error } = await supabase.rpc('delete_admin_cascade', {
            target_admin_id: userId
          })
          
          if (error) {
            console.error('❌ Cascade delete failed:', error)
            return { 
              success: false, 
              error: `Failed to delete admin: ${error.message}` 
            }
          }
          
          if (data && data.success) {
            console.log('✅ Cascade delete successful:', data)
            console.log(`📊 Total records deleted: ${data.total_records_deleted}`)
            console.log('📋 Breakdown:', data.deleted_counts)
            
            // Also remove from local storage if present
            if (userIndex !== -1) {
              users.splice(userIndex, 1)
              await saveUsersToStorage(users)
            }
            
            return { 
              success: true, 
              message: `Admin deleted successfully. Total records removed: ${data.total_records_deleted}`,
              deletionStats: data.deleted_counts
            }
          } else {
            return { 
              success: false, 
              error: data?.error || 'Cascade delete failed' 
            }
          }
        } catch (err) {
          console.error('❌ Error during cascade delete:', err)
          return { 
            success: false, 
            error: `Database error: ${err.message}` 
          }
        }
      } else {
        return { 
          success: false, 
          error: 'Cannot delete admin while offline. Please connect to the internet.'
        }
      }
    }

    // NORMAL CASE: Deleting manager/cashier (not admin)
    // Only admins and managers with can_manage_users permission can delete users
    if (!isCurrentUserAdmin && !(isCurrentUserManager && hasManageUsersPermission)) {
      return { success: false, error: 'Unauthorized: You do not have permission to delete users' }
    }

    // Managers can only delete cashiers in their own branch
    if (isCurrentUserManager) {
      if (userToDelete.role !== 'cashier') {
        return { success: false, error: 'Managers can only delete cashiers' }
      }
      if (userToDelete.branchId !== currentUser.branchId) {
        return { success: false, error: 'You can only delete cashiers in your branch' }
      }
    }

    // Remove user from local storage
    if (userIndex !== -1) {
      users.splice(userIndex, 1)
      await saveUsersToStorage(users)
    }

    // Try to delete from Supabase if online AND user has realtime access (Premium tier)
    const hasRealtimeAccess = session?.user?.has_realtime_access || false
    
    if (hasRealtimeAccess && isOnline()) {
      try {
        await supabase.from('users').delete().eq('id', userId)
      } catch (err) {
        console.warn('Could not delete user from Supabase:', err)
      }
    }
    
    return { success: true, message: 'User deleted successfully' }
  } catch (error) {
    console.error('Error deleting user:', error)
    return { success: false, error: 'Failed to delete user' }
  }
}

/**
 * Update current user's own profile
 * Allows users to update their own information (name, phone)
 * @param {string} userId - The user's ID
 * @param {object} profileData - Object containing profile fields to update
 * @returns {Promise<{success: boolean, error?: string}>}
 */
export const updateUserProfile = async (userId, profileData) => {
  try {
    if (!userId) {
      return { success: false, error: 'User ID is required' }
    }

    // Validate phone number format if provided (Kenyan format)
    if (profileData.phone_number) {
      const phone = profileData.phone_number.trim()
      // Accept formats: 254XXXXXXXXX, +254XXXXXXXXX, 07XXXXXXXX, 7XXXXXXXX
      const phoneRegex = /^(\+?254|0)?([17]\d{8})$/
      if (!phoneRegex.test(phone)) {
        return { success: false, error: 'Invalid phone number. Use format: 254XXXXXXXXX or 07XXXXXXXX' }
      }
      // Normalize to 254XXXXXXXXX format
      const match = phone.match(phoneRegex)
      if (match) {
        profileData.phone_number = '254' + match[2]
      }
    }

    // Get users from storage
    const users = await getUsersFromStorage()
    const userIndex = users.findIndex(u => u.id === userId)
    
    if (userIndex === -1) {
      return { success: false, error: 'User not found' }
    }

    // Update local storage
    if (profileData.name) {
      users[userIndex].name = profileData.name.trim()
    }
    if (profileData.phone_number) {
      users[userIndex].phone = profileData.phone_number
    }
    
    users[userIndex].updatedAt = new Date().toISOString()
    await saveUsersToStorage(users)

    // Keep active session in sync so profile fields survive page refresh.
    const existingSession = loadSession()
    if (existingSession?.user?.id === userId) {
      if (profileData.name) {
        existingSession.user.name = profileData.name.trim()
      }
      if (profileData.phone_number) {
        existingSession.user.phone = profileData.phone_number
        existingSession.user.phone_number = profileData.phone_number
      }
      existingSession.timestamp = new Date().toISOString()
      localStorage.setItem('pos-user-session', JSON.stringify(existingSession))
    }

    // Try to update in Supabase if online
    if (isSupabaseConfigured() && isOnline()) {
      try {
        const supabaseData = {
          updated_at: users[userIndex].updatedAt
        }
        
        if (profileData.name) {
          supabaseData.name = profileData.name.trim()
        }
        if (profileData.phone_number) {
          supabaseData.phone = profileData.phone_number
        }
        
        console.log('📤 Updating Supabase with:', supabaseData)
        console.log('🔑 User ID:', userId)
        
        const { data, error: supabaseError } = await supabase
          .from('users')
          .update(supabaseData)
          .eq('id', userId)
          .select()
        
        if (supabaseError) {
          console.error('❌ Supabase update error:', supabaseError)
          console.error('Error code:', supabaseError.code)
          console.error('Error message:', supabaseError.message)
          console.error('Error details:', supabaseError.details)
          console.warn('⚠️ Could not update profile in Supabase:', supabaseError.message)
          // Don't fail - local storage update succeeded
        } else {
          console.log('✅ Profile updated in Supabase')
          console.log('📊 Updated data:', data)
        }
      } catch (err) {
        console.error('⚠️ Exception updating profile in Supabase:', err)
        // Don't fail - local storage update succeeded
      }
    }
    
    return { success: true, message: 'Profile updated successfully' }
  } catch (error) {
    console.error('Error updating profile:', error)
    return { success: false, error: 'Failed to update profile' }
  }
}

/**
 * Update user details (admin or manager)
 * @param {string} userId - The ID of the user to update
 * @param {object} updateData - Object containing fields to update
 * @param {string} adminId - The admin ID
 */
export const updateUser = async (userId, updateData, adminId) => {
  try {
    if (!userId) {
      return { success: false, error: 'User ID is required' }
    }

    // Get current session to check permissions
    const session = loadSession()
    const currentUser = session?.user
    
    if (!currentUser) {
      return { success: false, error: 'Unauthorized: No active session' }
    }

    const users = await getUsersFromStorage()
    const userIndex = users.findIndex(u => u.id === userId)
    
    if (userIndex === -1) {
      return { success: false, error: 'User not found' }
    }

    const userToUpdate = users[userIndex]

    // Permission checks
    const isCurrentUserAdmin = currentUser.role === 'admin'
    const isCurrentUserManager = currentUser.role === 'manager'
    const hasManageUsersPermission = currentUser.permissions?.can_manage_users === true

    // Only admins and managers with can_manage_users permission can update users
    if (!isCurrentUserAdmin && !(isCurrentUserManager && hasManageUsersPermission)) {
      return { success: false, error: 'Unauthorized: You do not have permission to edit users' }
    }

    // Managers can only update cashiers in their own branch
    if (isCurrentUserManager) {
      if (userToUpdate.role !== 'cashier') {
        return { success: false, error: 'Managers can only edit cashiers' }
      }
      if (userToUpdate.branchId !== currentUser.branchId) {
        return { success: false, error: 'You can only edit cashiers in your branch' }
      }
      // Managers cannot change role or branch
      if (updateData.role && updateData.role !== 'cashier') {
        return { success: false, error: 'Managers cannot change user roles' }
      }
      if (updateData.branchId && updateData.branchId !== currentUser.branchId) {
        return { success: false, error: 'Managers cannot transfer users to other branches' }
      }
    }

    // CRITICAL: Managers and cashiers MUST have a branch assigned for data isolation
    const updatedRole = updateData.role || users[userIndex].role
    const updatedBranchId = updateData.branchId !== undefined ? updateData.branchId : users[userIndex].branchId
    
    if ((updatedRole === 'cashier' || updatedRole === 'manager') && !updatedBranchId) {
      return { success: false, error: `${updatedRole.charAt(0).toUpperCase() + updatedRole.slice(1)}s must be assigned to a branch` }
    }

    // Update allowed fields
    const allowedFields = ['name', 'email', 'role', 'branchId', 'permissions', 'password']
    for (const field of allowedFields) {
      if (updateData[field] !== undefined) {
        users[userIndex][field] = updateData[field]
      }
    }
    
    users[userIndex].updatedAt = new Date().toISOString()
    await saveUsersToStorage(users)

    // Try to update in Supabase if online (for ALL users - both Standard and Premium)
    if (isSupabaseConfigured() && isOnline()) {
      try {
        const supabaseData = {}
        
        // Only include fields that exist in Supabase schema (permissions stored in localStorage only)
        const allowedFields = ['name', 'role', 'phone', 'branch_id', 'is_active']
        
        for (const field of allowedFields) {
          let camelField = field === 'is_active' ? 'isActive' : field === 'branch_id' ? 'branchId' : field
          if (updateData[camelField] !== undefined) {
            supabaseData[field] = updateData[camelField]
          }
        }
        
        supabaseData.updated_at = users[userIndex].updatedAt
        
        await supabase.from('users').update(supabaseData).eq('id', userId)
        console.log('✅ User updated in Supabase')
      } catch (err) {
        console.warn('⚠️ Could not update user in Supabase (will use local storage):', err.message)
      }
    }
    
    return { success: true, message: 'User updated successfully' }
  } catch (error) {
    console.error('Error updating user:', error)
    return { success: false, error: 'Failed to update user' }
  }
}

/**
 * Block a user account (temporary or permanent)
 * Only super admins can block users
 */
export const blockUserAccount = async (userId, blockType, reason, blockedBy, durationDays = null) => {
  try {
    if (!userId || !blockType || !reason || !blockedBy) {
      return { success: false, error: 'Missing required parameters' }
    }

    if (blockType !== 'temporary' && blockType !== 'permanent') {
      return { success: false, error: 'Invalid block type. Must be "temporary" or "permanent"' }
    }

    // Get current session
    const session = loadSession()
    const currentUser = session?.user
    
    if (!currentUser?.is_super_admin) {
      return { success: false, error: 'Only super admins can block user accounts' }
    }

    // Call Supabase function if online
    if (isOnline()) {
      try {
        const { data, error } = await supabase.rpc('block_user_account', {
          target_user_id: userId,
          block_type_param: blockType,
          reason: reason,
          blocked_by_id: blockedBy,
          block_duration_days: blockType === 'temporary' ? durationDays : null
        })

        if (error) {
          console.error('❌ Block user failed:', error)
          return { success: false, error: `Failed to block user: ${error.message}` }
        }

        if (data && data.success) {
          console.log('✅ User blocked successfully:', data)
          
          // Also update local storage for offline access
          const users = await getUsersFromStorage()
          const userIndex = users.findIndex(u => u.id === userId)
          if (userIndex !== -1) {
            users[userIndex].is_blocked = true
            users[userIndex].isBlocked = true
            users[userIndex].block_type = blockType
            users[userIndex].blockType = blockType
            users[userIndex].blocked_reason = reason
            users[userIndex].blockedReason = reason
            users[userIndex].blocked_at = new Date().toISOString()
            users[userIndex].blocked_by = blockedBy
            if (blockType === 'temporary' && durationDays) {
              const blockedUntil = new Date()
              blockedUntil.setDate(blockedUntil.getDate() + durationDays)
              users[userIndex].blocked_until = blockedUntil.toISOString()
              users[userIndex].blockedUntil = blockedUntil.toISOString()
            }
            await saveUsersToStorage(users)
          }
          
          return {
            success: true,
            message: `User blocked successfully (${blockType})`,
            data: data
          }
        } else {
          return { success: false, error: data?.error || 'Block failed' }
        }
      } catch (err) {
        console.error('❌ Error blocking user:', err)
        return { success: false, error: `Database error: ${err.message}` }
      }
    } else {
      return { success: false, error: 'Cannot block user while offline. Please connect to the internet.' }
    }
  } catch (error) {
    console.error('Error blocking user:', error)
    return { success: false, error: 'Failed to block user' }
  }
}

/**
 * Unblock a user account
 * Only super admins can unblock users
 */
export const unblockUserAccount = async (userId, unblockedBy) => {
  try {
    if (!userId || !unblockedBy) {
      return { success: false, error: 'User ID and unblocked_by are required' }
    }

    // Get current session
    const session = loadSession()
    const currentUser = session?.user
    
    if (!currentUser?.is_super_admin) {
      return { success: false, error: 'Only super admins can unblock user accounts' }
    }

    // Call Supabase function if online
    if (isOnline()) {
      try {
        const { data, error } = await supabase.rpc('unblock_user_account', {
          target_user_id: userId,
          unblocked_by_id: unblockedBy
        })

        if (error) {
          console.error('❌ Unblock user failed:', error)
          return { success: false, error: `Failed to unblock user: ${error.message}` }
        }

        if (data && data.success) {
          console.log('✅ User unblocked successfully:', data)
          
          // Also update local storage
          const users = await getUsersFromStorage()
          const userIndex = users.findIndex(u => u.id === userId)
          if (userIndex !== -1) {
            users[userIndex].is_blocked = false
            users[userIndex].isBlocked = false
            users[userIndex].block_type = null
            users[userIndex].blockType = null
            users[userIndex].blocked_reason = null
            users[userIndex].blockedReason = null
            users[userIndex].blocked_at = null
            users[userIndex].blocked_until = null
            users[userIndex].blockedUntil = null
            users[userIndex].blocked_by = null
            await saveUsersToStorage(users)
          }
          
          return {
            success: true,
            message: 'User unblocked successfully',
            data: data
          }
        } else {
          return { success: false, error: data?.error || 'Unblock failed' }
        }
      } catch (err) {
        console.error('❌ Error unblocking user:', err)
        return { success: false, error: `Database error: ${err.message}` }
      }
    } else {
      return { success: false, error: 'Cannot unblock user while offline. Please connect to the internet.' }
    }
  } catch (error) {
    console.error('Error unblocking user:', error)
    return { success: false, error: 'Failed to unblock user' }
  }
}
