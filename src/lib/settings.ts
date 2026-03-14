/**
 * Business Settings
 * Centralized business information and settings
 */

export const BUSINESS_INFO = {
  name: "DK POS",
  tagline: "Point of Sale System",
  address: "P.O. Box 1234-00100",
  city: "Nairobi, Kenya",
  phone: "0729239973",
  email: "dkmbugua70@gmail.com",
  website: "www.dkpos.co.ke",
  taxId: "A001234567Z", // KRA PIN
  currency: "KES", // Currency code
};

export const APP_SETTINGS = {
  appName: "DK POS",
  version: "1.0.0",
  supportEmail: "dkmbugua70@gmail.com",
  minPasswordLength: 8,
  sessionTimeout: 3600000, // 1 hour in milliseconds
} as const;

export const RECEIPT_SETTINGS = {
  showLogo: true,
  showBarcode: false,
  footerMessage: "Thank you for your business!",
  returnPolicy: "Goods once sold are not returnable",
  includeBusinessDetails: true,
} as const;

/**
 * BUSINESS DAY CONFIGURATION
 * 
 * A "business day" is the operational period for your business.
 * It can span across calendar days for businesses with overnight operations.
 * 
 * Examples:
 *   - Restaurant (6 AM - 6 AM): Start hour = 6
 *     • March 6 at 3 AM belongs to March 5 business day
 *     • March 6 at 8 AM belongs to March 6 business day
 * 
 *   - Club (7 AM - 5 AM): Start hour = 7
 *     • March 6 at 4 AM belongs to March 5 business day  
 *     • March 6 at 9 AM belongs to March 6 business day
 * 
 *   - Regular shop (Midnight - Midnight): Start hour = 0
 *     • Every transaction on March 6 belongs to March 6 business day
 */
export const BUSINESS_DAY_SETTINGS = {
  /**
   * Hour (0-23) when the business day starts.
   * 
   * Common values:
   *   0  = Midnight (standard calendar day)
   *   6  = 6 AM (restaurants, retail shops)
   *   7  = 7 AM (clubs, bars)
   *   8  = 8 AM (offices)
   * 
   * Transactions before this hour belong to the PREVIOUS business day.
   */
  startHour: 6,
  
  /**
   * Human-readable description shown in UI to explain business day concept
   */
  description: "Business day runs from 6:00 AM to 5:59 AM next day",
};
