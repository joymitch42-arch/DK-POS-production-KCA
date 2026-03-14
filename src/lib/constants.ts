/**
 * Application Constants
 * Centralized constant values to avoid magic numbers and strings
 */

// Tax Configuration
export const TAX_RATE = 0.16; // 16% VAT (Kenya standard rate)

// Barcode Configuration
export const BARCODE_MIN_LENGTH = 8;

// Receipt Configuration
export const RECEIPT_PREFIX = 'RCP';

// Stock Levels
export const STOCK_LEVELS = {
  LOW: 10,
  CRITICAL: 0,
} as const;

// Currency
export const CURRENCY = 'KES';
export const CURRENCY_SYMBOL = 'KES';

// Date Formats
export const DATE_FORMAT = {
  SHORT: 'dd/MM/yyyy',
  LONG: 'dd MMMM yyyy',
  DATETIME: 'dd/MM/yyyy HH:mm',
} as const;

// Pagination
export const DEFAULT_PAGE_SIZE = 20;
export const PRODUCTS_PER_PAGE = 50;

// UI Constants
export const BORDER_RADIUS = {
  sm: '0.25rem',
  md: '0.5rem',
  lg: '0.75rem',
} as const;

// Storage Keys
export const STORAGE_KEYS = {
  PRODUCTS: 'mezani_products',
  SALES: 'mezani_sales',
  CUSTOMERS: 'mezani_customers',
  EXPENSES: 'mezani_expenses',
  USERS: 'mezani_users',
  SETTINGS: 'mezani_settings',
} as const;

// Payment Methods
export const PAYMENT_METHODS = {
  CASH: 'cash',
  MPESA: 'mpesa',
  CARD: 'card',
  CREDIT: 'credit',
} as const;

// User Roles
export const USER_ROLES = {
  ADMIN: 'admin',
  MANAGER: 'manager',
  CASHIER: 'cashier',
} as const;

// Product Categories (default)
export const DEFAULT_CATEGORIES = [
  'Beer',
  'Wine',
  'Spirits',
  'Soft Drinks',
  'Mixers',
  'Snacks',
  'Other',
] as const;

// Stock Adjustment Types
export const STOCK_ADJUSTMENT_TYPES = {
  DAMAGED: 'damaged',
  EXPIRED: 'expired',
  LOST: 'lost',
  RETURNED: 'returned',
  FOUND: 'found',
  CORRECTION: 'correction',
} as const;

export const STOCK_ADJUSTMENT_LABELS = {
  damaged: { label: 'Damaged', icon: '⚠️' },
  expired: { label: 'Expired', icon: '📅' },
  lost: { label: 'Lost/Stolen', icon: '❌' },
  returned: { label: 'Returned to Supplier', icon: '↩️' },
  found: { label: 'Found/Recovered', icon: '✅' },
  correction: { label: 'Manual Correction', icon: '🔧' },
} as const;

// Stock Filter Types
export const STOCK_FILTERS = {
  ALL: 'All Stock',
  LOW: 'Low Stock',
  OUT: 'Out of Stock',
  IN_STOCK: 'In Stock',
} as const;

// Expiry Filter Types
export const EXPIRY_FILTERS = {
  ALL: 'All',
  EXPIRED: 'Expired',
  EXPIRING_SOON: 'Expiring Soon (7 days)',
  VALID: 'Valid',
} as const;

// Quick adjustment quantity
export const QUICK_ADJUST_QUANTITY = 1;

// Expense Categories
export const EXPENSE_CATEGORIES = [
  'Operations',
  'Utilities',
  'Rent',
  'Salaries',
  'Supplies',
  'Marketing',
  'Transport',
  'Maintenance',
  'Other',
] as const;

// Expense Settings
export const DEFAULT_SPENDING_LIMIT_PERCENTAGE = 70; // Alert when expenses exceed 70% of income
export const DEFAULT_ENABLE_SPENDING_ALERTS = true;

// Expense Date Ranges
export const EXPENSE_DATE_RANGES = ['today', 'week', 'month', 'all'] as const;
export type ExpenseDateRange = typeof EXPENSE_DATE_RANGES[number];

// Reporting Constants
export const DEFAULT_COST_MARGIN = 0.6; // Default to 60% cost if cost price not found
export const DEFAULT_BUSINESS_START_TIME = '07:00'; // Default business hours start
export const DEFAULT_BUSINESS_END_TIME = '17:00'; // Default business hours end
