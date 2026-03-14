/**
 * Debug utilities for development mode
 * Conditionally logs only when verbose logging is enabled
 * 
 * To enable verbose logging in browser console:
 *   window.dkPosDebug.enable()
 * 
 * To disable:
 *   window.dkPosDebug.disable()
 */

const DEBUG_KEY = 'dk-pos-debug-enabled'

// Check if verbose logging is enabled (off by default to reduce console spam)
const isVerboseEnabled = () => {
  if (typeof window === 'undefined') return false
  return window.localStorage?.getItem(DEBUG_KEY) === 'true'
}

// Enable verbose logging
const enableVerbose = () => {
  if (typeof window !== 'undefined') {
    window.localStorage?.setItem(DEBUG_KEY, 'true')
    console.log('🔧 Verbose logging enabled. Refresh page to see detailed logs.')
  }
}

// Disable verbose logging  
const disableVerbose = () => {
  if (typeof window !== 'undefined') {
    window.localStorage?.removeItem(DEBUG_KEY)
    console.log('🔧 Verbose logging disabled.')
  }
}

// Expose debug controls to window
if (typeof window !== 'undefined') {
  window.dkPosDebug = {
    enable: enableVerbose,
    disable: disableVerbose,
    isEnabled: isVerboseEnabled
  }
}

/**
 * Development-only console log (only when verbose is enabled)
 */
export const devLog = (...args) => {
  if (isVerboseEnabled()) {
    console.log('[DEV]', ...args)
  }
}

/**
 * Development-only console warn (only when verbose is enabled)
 */
export const devWarn = (...args) => {
  if (isVerboseEnabled()) {
    console.warn('[DEV WARNING]', ...args)
  }
}

/**
 * Development-only console error
 * Errors are always logged regardless of environment
 */
export const devError = (...args) => {
  console.error('[ERROR]', ...args)
}

/**
 * Development-only console table (only when verbose is enabled)
 */
export const devTable = (data, label = '') => {
  if (isVerboseEnabled()) {
    console.log(`[DEV TABLE] ${label}`)
    console.table(data)
  }
}

/**
 * Development-only console group (only when verbose is enabled)
 */
export const devGroup = (label, callback) => {
  if (isVerboseEnabled()) {
    console.group(`[DEV] ${label}`)
    callback()
    console.groupEnd()
  }
}

/**
 * Performance timing utility (only when verbose is enabled)
 */
export const devTime = (label) => {
  if (isVerboseEnabled()) {
    console.time(`[DEV TIMER] ${label}`)
  }
}

export const devTimeEnd = (label) => {
  if (isVerboseEnabled()) {
    console.timeEnd(`[DEV TIMER] ${label}`)
  }
}

/**
 * Debug object with pretty formatting (only when verbose is enabled)
 */
export const devDebug = (label, obj) => {
  if (isVerboseEnabled()) {
    console.log(`[DEV DEBUG] ${label}:`, JSON.stringify(obj, null, 2))
  }
}

// Export the check function for use in other modules
export { isVerboseEnabled }
