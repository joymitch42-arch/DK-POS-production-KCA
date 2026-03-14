"use client"

import { useState } from "react"
import TopBar from "../components/TopBar"

export default function UserGuidePage() {
  const [searchTerm, setSearchTerm] = useState("")
  const [activeSection, setActiveSection] = useState("")

  const guideContent = [
    {
      id: "getting-started",
      title: "🚀 Getting Started",
      icon: "🚀",
      content: [
        {
          subtitle: "Creating an Account",
          steps: [
            "Open DK POS in your browser",
            "Click 'Create admin account' at the bottom of the login page",
            "Fill in your full name, email address, and a strong password",
            "Password must be at least 8 characters with uppercase, lowercase, and a number",
            "Click 'Create Account' — you'll be logged in automatically"
          ],
          tips: "Only Administrator accounts can be self-registered. Admins can then create Cashier and Manager accounts from Admin Settings."
        },
        {
          subtitle: "Logging In",
          steps: [
            "Open DK POS in your browser",
            "Enter your email address and password",
            "Select your role (Admin, Manager, or Cashier)",
            "Click the 'Sign In' button",
            "You'll be taken to your role's default page"
          ],
          tips: "Your account locks for 15 minutes after 5 failed login attempts. All data is stored locally on your device for offline operation."
        },
        {
          subtitle: "Understanding Roles",
          steps: [
            "Administrator — Full access to all features: Dashboard, POS, Inventory, Customers, Suppliers, Purchase Orders, Payments, Expense Tracker, Reports, Transaction History, Admin Settings, Backup & Restore, User Guide",
            "Manager — Access to: Dashboard (inventory stats & analytics), Inventory, Suppliers, Purchase Orders, Payments, Reports, Transaction History, User Guide",
            "Cashier — Access to: POS System, Dashboard (daily totals & shift management), Customers, Reports, Transaction History (own transactions), User Guide"
          ],
          tips: "Some pages show 'Access Restricted' if your role doesn't have permission. Contact your admin to update access."
        }
      ]
    },
    {
      id: "pos-system",
      title: "🛒 Point of Sale (POS)",
      icon: "🛒",
      content: [
        {
          subtitle: "Making a Sale",
          steps: [
            "Click 'POS System' in the sidebar menu",
            "Browse products by category (Wine, Whisky, Vodka, Beer, etc.) or use the search bar",
            "Filter by expiry status: All, Fresh, Expiring Soon, or Expired",
            "Toggle between Grid view (cards) or Table view",
            "Click on a product to add it to the cart",
            "Adjust quantity using + and − buttons in the cart panel",
            "Apply a discount if applicable",
            "Click 'Complete Sale' to proceed to payment"
          ],
          tips: "If you have a barcode scanner connected, it will auto-detect scanned barcodes and add products to the cart."
        },
        {
          subtitle: "Payment Methods",
          steps: [
            "Cash — Enter the amount paid by the customer, the system calculates change automatically",
            "M-Pesa — Enter the 10-character M-Pesa confirmation code (e.g., SYD123456X). Must start with a letter followed by alphanumeric characters",
            "Split Payment — Split the total between Cash and M-Pesa. Enter the cash portion and M-Pesa code for the remainder",
            "Credit Sale — Select an existing customer or create a new one. The amount is added to their credit balance"
          ],
          tips: "For Cash payments, quick-select buttons (Exact, 1000, 2000, 5000) help speed up the process. A receipt is generated after every completed sale."
        },
        {
          subtitle: "Credit Sales",
          steps: [
            "Add items to cart and click 'Complete Sale'",
            "Select 'Credit Sale' as the payment method",
            "Choose from two options in the Credit Sale modal:",
            "  → Select Customer — Search and pick an existing customer from the list",
            "  → New Customer — Create a customer inline with Name, Phone, Credit Limit, and Due Date",
            "Review the customer's available credit before confirming",
            "Click to confirm — the balance updates automatically"
          ],
          tips: "Customers with exceeded credit limits show a warning but can still be selected. You can increase their limit from the Customers page."
        }
      ]
    },
    {
      id: "inventory",
      title: "📦 Managing Inventory",
      icon: "📦",
      content: [
        {
          subtitle: "Adding New Products",
          steps: [
            "Click 'Inventory' in the sidebar (Admin & Manager only)",
            "Click the '+ Add Product' button",
            "Fill in product details:",
            "  → Product Name (required)",
            "  → Category — Red Wine, White Wine, Rosé Wine, Sparkling Wine, Whisky, Vodka, Rum, Gin, Tequila, Brandy, Liqueur, Beer, Spirits, Mixers, Other",
            "  → Product Code/SKU (optional) — scan a barcode or type manually. Auto-generates if left blank",
            "  → Cost Price (what you pay to the supplier)",
            "  → Selling Price (what the customer pays) — required, must be greater than 0",
            "  → Quantity in stock",
            "  → Low Stock Alert level (reorder when stock falls below this number)",
            "  → Product Image — upload or drag & drop (max 5MB, PNG/JPG/GIF)",
            "Alcohol-specific fields:",
            "  → Alcohol % (ABV)",
            "  → Bottle Size (330ml, 350ml, 500ml, 750ml, 1L, 1.5L)",
            "  → KEBS License Number (optional)",
            "  → Inventory Unit (Bottle, Case, Pack)",
            "  → Expiry Date (optional)",
            "Click 'Add Product' to save"
          ],
          tips: "The system automatically calculates VAT (16%), profit margin, and markup in real-time as you enter cost and selling prices."
        },
        {
          subtitle: "Editing Products",
          steps: [
            "Find the product in the inventory table",
            "Click the Edit button (pencil icon)",
            "Update any fields — pricing, quantity, category, expiry, image, etc.",
            "Click 'Save Changes' to apply"
          ],
          tips: "You can also generate barcodes for products using the barcode button on each product row."
        },
        {
          subtitle: "Stock Adjustments",
          steps: [
            "Click the adjustment button on any product",
            "Select the reason for adjustment:",
            "  → Damaged — for broken items",
            "  → Expired — for items past expiry",
            "  → Lost/Stolen — for missing inventory",
            "  → Found/Recovered — for items you found",
            "  → Manual Correction — for counting errors",
            "Enter the quantity to adjust",
            "Add notes if needed",
            "Click 'Apply Adjustment'"
          ],
          tips: "All adjustments are tracked with timestamps and user info for auditing purposes."
        },
        {
          subtitle: "Stock Count",
          steps: [
            "Use the Stock Count feature to reconcile physical stock with system records",
            "Enter the actual physical count for each product",
            "The system highlights discrepancies between physical count and system quantity",
            "Confirm adjustments to update inventory"
          ],
          tips: "Filter inventory by: Category, Expiry (Expired, Expiring Soon within 7 days, Valid), or Stock level (Low Stock, Out of Stock, In Stock)."
        }
      ]
    },
    {
      id: "customers",
      title: "👥 Managing Customers",
      icon: "👥",
      content: [
        {
          subtitle: "Adding New Customers",
          steps: [
            "Click 'Customers' in the sidebar",
            "Click '+ Add Customer' button",
            "Enter customer information:",
            "  → Name (required)",
            "  → Phone number (required)",
            "  → Address (optional)",
            "  → Credit limit (for offering credit sales)",
            "  → Special Pricing (enable for preferred customers)",
            "  → Discount Rate (%)",
            "  → Loan Amount, Loan Date, and Loan Due Date (for tracking loans)",
            "Click 'Add Customer' to save"
          ],
          tips: "Customers with overdue loans are highlighted in red, and loans due today appear in yellow."
        },
        {
          subtitle: "Recording Payments",
          steps: [
            "Go to the Customers page",
            "Find the customer with an outstanding balance",
            "Click 'View' button to open their details",
            "Click the payment option",
            "Enter the amount being paid",
            "Use quick buttons for 50% or Full Payment",
            "Click 'Confirm Payment'"
          ],
          tips: "Partial payments are supported — customers can pay over time. The summary cards at the top show Total Customers, Customers with Loans, and Total Loans Outstanding."
        }
      ]
    },
    {
      id: "suppliers",
      title: "🏭 Managing Suppliers",
      icon: "🏭",
      content: [
        {
          subtitle: "Adding Suppliers",
          steps: [
            "Click 'Suppliers' in the sidebar",
            "Click '+ Add Supplier' button",
            "Enter supplier details:",
            "  → Supplier Name (required)",
            "  → Phone number (required)",
            "  → Email (optional)",
            "  → Category (optional)",
            "  → Products Supplied (text description)",
            "  → Address (optional)",
            "  → Notes (optional)",
            "Click 'Add Supplier'"
          ],
          tips: "Suppliers are displayed as cards showing phone, email, products supplied, and outstanding balance. Use the search bar to find suppliers by name, phone, or email."
        }
      ]
    },
    {
      id: "purchase-orders",
      title: "📋 Purchase Orders",
      icon: "📋",
      content: [
        {
          subtitle: "Creating Purchase Orders",
          steps: [
            "Click 'Purchase Orders' in the sidebar",
            "Click '+ Create PO' button",
            "Select a supplier from the dropdown",
            "Add items to the order:",
            "  → Select existing products from your inventory",
            "  → Or add new products not yet in inventory",
            "  → Enter quantity needed",
            "  → Verify cost price (auto-fills from inventory)",
            "  → Set selling price for new products",
            "Set expected delivery date (optional)",
            "Add notes if needed",
            "Click 'Create Purchase Order'"
          ],
          tips: "Purchase orders are auto-numbered (PO-00001, PO-00002, etc.) for easy tracking."
        },
        {
          subtitle: "Managing Orders",
          steps: [
            "View your orders list with status indicators:",
            "  → Draft — order created but not sent",
            "  → Ordered — order confirmed with supplier",
            "  → Partially Received — some items have arrived",
            "  → Received — all items received",
            "  → Cancelled — order was cancelled",
            "Click on any order to view its details",
            "For draft orders, click 'Confirm Order' to mark as ordered",
            "When goods arrive, click 'Mark as Received'",
            "Cancel orders if they're no longer needed"
          ],
          tips: "Received orders automatically update your inventory quantities. The system tracks who created and modified each order."
        }
      ]
    },
    {
      id: "supplier-payments",
      title: "💳 Supplier Payments",
      icon: "💳",
      content: [
        {
          subtitle: "Tracking Supplier Payments",
          steps: [
            "Click 'Payments' in the sidebar (Admin & Manager only)",
            "View outstanding balances for each supplier",
            "Select a supplier to see their payment history",
            "Record a new payment against a received purchase order",
            "Track partial payments — pay in installments"
          ],
          tips: "The system calculates outstanding amounts automatically based on received purchase orders minus payments made."
        }
      ]
    },
    {
      id: "expenses",
      title: "💰 Expense Tracker",
      icon: "💰",
      content: [
        {
          subtitle: "Recording Expenses",
          steps: [
            "Click 'Expense Tracker' in the sidebar (Admin only)",
            "Click to add a new expense entry",
            "Select a category: Operations, Utilities, Rent, Salaries, Supplies, Marketing, Transport, Maintenance, or enter a custom category",
            "Enter the amount and any notes",
            "Save the expense"
          ],
          tips: "You can also record Income entries (such as loan repayments) alongside expenses for a complete financial picture."
        },
        {
          subtitle: "Expense Summary & Accountability",
          steps: [
            "View the summary at the top: Total Income (sales + loan repayments), Total Expenses, Cash Income, M-Pesa Income",
            "Filter by date range: Today, This Week, This Month, or All",
            "Click on any summary card to open the Accountability Modal with per-cashier breakdowns",
            "Export your expense data to CSV for accounting"
          ],
          tips: "Set spending limit alerts to get notified when expenses approach a configurable percentage of income."
        }
      ]
    },
    {
      id: "reports",
      title: "📊 Reports",
      icon: "📊",
      content: [
        {
          subtitle: "Viewing Sales Reports",
          steps: [
            "Click 'Reports' in the sidebar",
            "Select a date range: Today, Yesterday, This Week, This Month, or Custom date range",
            "Filter by payment method (Cash, M-Pesa, or All)",
            "Filter by cashier (Admin only — see all cashiers or pick a specific one)",
            "Filter by shift or time of day",
            "View interactive charts:",
            "  → Payment method breakdown (Cash vs M-Pesa split)",
            "  → Daily sales trends",
            "  → Top-selling products",
            "  → Product profit analysis"
          ],
          tips: "The Profit Summary section shows Total Revenue, Total Cost, Total Profit, and Profit Margin at a glance."
        },
        {
          subtitle: "Exporting Reports",
          steps: [
            "Apply your desired filters (date range, payment method, etc.)",
            "Click the 'Export CSV' button",
            "The download includes all filtered data",
            "Sort products by revenue or quantity sold"
          ],
          tips: "Export regularly for your bookkeeping and tax records."
        }
      ]
    },
    {
      id: "transactions",
      title: "📜 Transaction History",
      icon: "📜",
      content: [
        {
          subtitle: "Viewing Transactions",
          steps: [
            "Click 'Transaction History' in the sidebar",
            "Browse the full transaction list (20 per page with pagination)",
            "Filter transactions by:",
            "  → Date: Today, This Week, This Month, All, or Custom range",
            "  → Payment method: Cash, M-Pesa, or All",
            "  → Status: Completed, Pending Cancellation, Cancelled",
            "  → Cashier (Admin only): View transactions for a specific cashier",
            "  → Shift and time filters",
            "Click on any transaction to view its full details",
            "Toggle 'Show cancelled transactions' to include/exclude cancelled sales"
          ],
          tips: "Cashiers see only their own transactions. Admins see all transactions and can access the Trash Bin for deleted items."
        },
        {
          subtitle: "Exporting Transactions",
          steps: [
            "Apply your desired filters",
            "Click the 'Export CSV' button to download",
            "The export includes: Transaction ID, Date, Items, Total, Payment Method, Cashier, and Status"
          ],
          tips: "Each transaction has a unique 8-character ID for easy reference."
        }
      ]
    },
    {
      id: "dashboards",
      title: "📈 Dashboards",
      icon: "📈",
      content: [
        {
          subtitle: "Admin Dashboard",
          steps: [
            "The Admin Dashboard shows 5 key metrics for the last 24 hours:",
            "  → Total Earnings (all sales)",
            "  → Cash Collected",
            "  → M-Pesa Collected",
            "  → Total Expenses",
            "  → Net Profit",
            "Click any metric card to open the Accountability Modal with per-cashier breakdowns",
            "View alert cards: Spending Limits, Low Stock, Expired Products, Expiring Soon",
            "Review the Shift Accountability section showing each cashier's shift totals",
            "Monitor the Activity Feed and Recent Transactions",
            "Access Admin Notifications (cancellation requests, system alerts) via the bell icon"
          ],
          tips: "The Dashboard is your financial command center — click any KPI card for detailed per-cashier accountability."
        },
        {
          subtitle: "Manager Dashboard",
          steps: [
            "View inventory statistics including low stock alerts",
            "Sales analytics: Most Sold (top 10), Least Sold (bottom 10), and Never Sold products",
            "Product revenue tracking helps identify best and worst performers"
          ],
          tips: "Use the 'Never Sold' list to identify dead stock that may need promotion or clearance."
        },
        {
          subtitle: "Cashier Dashboard",
          steps: [
            "View your daily totals: sales count, total amount, average sale",
            "Start your shift by clicking 'Start Shift' — this tracks all your transactions during the shift",
            "End your shift by clicking 'End Shift' — a shift summary will be generated",
            "Select a specific date to view that day's performance",
            "View your recent transactions at the bottom"
          ],
          tips: "Always start your shift at the beginning of work and end it when done — this helps with accountability and reporting."
        }
      ]
    },
    {
      id: "admin-settings",
      title: "⚙️ Admin Settings",
      icon: "⚙️",
      content: [
        {
          subtitle: "Managing Users",
          steps: [
            "Click 'Admin Settings' in the sidebar (Admin only)",
            "View all registered users and their roles",
            "Click '+ Add User' to create a new account:",
            "  → Enter Name, Email, and Password",
            "  → Select Role: Cashier (with configurable permissions)",
            "  → Set permissions: View Reports, Manage Inventory, Manage Customers, View Dashboard, Manage Expenses",
            "Reset any user's password using the 'Reset Password' option",
            "Deactivate a user account if they no longer need access"
          ],
          tips: "Deactivated users cannot log in but their transaction history is preserved. Only admins can create Cashier and Manager accounts."
        }
      ]
    },
    {
      id: "backup",
      title: "💾 Backup & Restore",
      icon: "💾",
      content: [
        {
          subtitle: "Backing Up Your Data",
          steps: [
            "Click 'Backup & Restore' in the sidebar (Admin only)",
            "Click 'Download Backup' to export all data as JSON",
            "Or use 'Export CSV' for spreadsheet-compatible format",
            "Save the file to a safe location (USB drive, cloud storage, etc.)",
            "Enable Auto-Backup to create daily backups automatically",
            "View your backup history to see past backups"
          ],
          tips: "Keep backups in multiple locations. Enable auto-backup so you never lose data even if you forget to back up manually."
        },
        {
          subtitle: "Restoring Data",
          steps: [
            "Click 'Backup & Restore' in the sidebar",
            "Click 'Choose File' under the Restore section",
            "Select your backup file (JSON format)",
            "Click 'Restore Data'",
            "Confirm the restoration when prompted"
          ],
          tips: "IMPORTANT: Restoring will replace all current data! Always create a fresh backup before restoring."
        },
        {
          subtitle: "Recovering Deleted Items",
          steps: [
            "In the Backup & Restore page, look for the Trash Bin section",
            "Browse deleted items (products, transactions, etc.)",
            "Select items you want to recover",
            "Click 'Restore' to bring them back",
            "You can also restore items deleted within a specific time range"
          ],
          tips: "Deleted items are soft-deleted and kept in the trash bin — they can be recovered unless permanently purged."
        }
      ]
    }
  ]

  // Filter content based on search
  const filteredContent = guideContent.filter(section => {
    if (!searchTerm) return true
    const searchLower = searchTerm.toLowerCase()
    return (
      section.title.toLowerCase().includes(searchLower) ||
      section.content.some(item => 
        item.subtitle.toLowerCase().includes(searchLower) ||
        item.steps.some(step => step.toLowerCase().includes(searchLower))
      )
    )
  })

  const scrollToSection = (sectionId) => {
    setActiveSection(sectionId)
    const element = document.getElementById(sectionId)
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar
        title="📖 User Guide"
        subtitle="Step-by-step instructions for using the system"
      />

      <div className="flex-1 overflow-auto bg-background">
        <div className="max-w-7xl mx-auto p-6">
          
          {/* Search Bar */}
          <div className="mb-8 sticky top-0 bg-background z-10 pb-4">
            <div className="relative">
              <input
                type="text"
                placeholder="🔍 Search for help... (e.g., 'how to add product', 'make a sale', 'record payment')"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full px-6 py-4 text-lg border-2 border-primary/30 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground shadow-lg"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm("")}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  ✕
                </button>
              )}
            </div>
            
            {/* Quick Navigation */}
            <div className="mt-4 flex flex-wrap gap-2">
              {guideContent.map(section => (
                <button
                  key={section.id}
                  onClick={() => scrollToSection(section.id)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                    activeSection === section.id
                      ? 'bg-primary text-primary-foreground shadow-md scale-105'
                      : 'bg-card text-foreground border-2 border-border hover:border-primary hover:shadow'
                  }`}
                >
                  {section.icon} {section.title.replace(/^[^\s]+\s/, '')}
                </button>
              ))}
            </div>
          </div>

          {/* Welcome Message */}
          {!searchTerm && (
            <div className="mb-8 bg-linear-to-r from-primary/10 to-primary/5 border-2 border-primary/20 rounded-xl p-6">
              <h2 className="text-2xl font-bold text-foreground mb-3">👋 Welcome to DK POS User Guide!</h2>
              <p className="text-foreground/80 text-lg mb-4">
                This guide will help you learn how to use all features of the system. Each section includes:
              </p>
              <ul className="space-y-2 text-foreground/80">
                <li className="flex items-start gap-2">
                  <span className="text-primary font-bold">→</span>
                  <span>Step-by-step instructions</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-primary font-bold">→</span>
                  <span>Helpful tips and best practices</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-primary font-bold">→</span>
                  <span>Visual examples where helpful</span>
                </li>
              </ul>
              <p className="mt-4 text-sm text-muted-foreground">
                💡 Tip: Use the search bar above to quickly find what you need!
              </p>
            </div>
          )}

          {/* Guide Sections */}
          <div className="space-y-8">
            {filteredContent.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-xl text-muted-foreground">
                  No results found for "{searchTerm}"
                </p>
                <p className="text-sm text-muted-foreground mt-2">
                  Try different keywords or browse all sections above
                </p>
              </div>
            ) : (
              filteredContent.map(section => (
                <div
                  key={section.id}
                  id={section.id}
                  className="bg-card border-2 border-border rounded-xl shadow-lg overflow-hidden"
                >
                  <div className="bg-primary/10 border-b-2 border-border px-6 py-4">
                    <h2 className="text-2xl font-bold text-foreground">
                      {section.title}
                    </h2>
                  </div>

                  <div className="p-6 space-y-6">
                    {section.content.map((item, idx) => (
                      <div key={idx} className="space-y-4">
                        <h3 className="text-xl font-semibold text-primary">
                          {item.subtitle}
                        </h3>

                        <div className="bg-muted/30 rounded-lg p-4">
                          <h4 className="font-semibold text-foreground mb-3 flex items-center gap-2">
                            <span className="text-primary">📝</span>
                            Steps:
                          </h4>
                          <ol className="space-y-2">
                            {item.steps.map((step, stepIdx) => (
                              <li
                                key={stepIdx}
                                className="flex items-start gap-3 text-foreground"
                              >
                                <span className="shrink-0 w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-xs font-bold">
                                  {stepIdx + 1}
                                </span>
                                <span className="flex-1">{step}</span>
                              </li>
                            ))}
                          </ol>
                        </div>

                        {item.tips && (
                          <div className="bg-yellow-50 dark:bg-yellow-900/20 border-2 border-yellow-300 dark:border-yellow-700 rounded-lg p-4">
                            <p className="text-sm flex items-start gap-2">
                              <span className="text-yellow-600 dark:text-yellow-400 font-bold text-lg">💡</span>
                              <span className="text-foreground">
                                <strong>Tip:</strong> {item.tips}
                              </span>
                            </p>
                          </div>
                        )}

                        {idx < section.content.length - 1 && (
                          <div className="border-t border-border/50 my-4"></div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Need More Help Section */}
          <div className="mt-12 bg-linear-to-r from-blue-50 to-blue-100 dark:from-blue-900/20 dark:to-blue-800/20 border-2 border-blue-200 dark:border-blue-800 rounded-xl p-8 text-center">
            <h3 className="text-2xl font-bold text-foreground mb-3">
              Need More Help?
            </h3>
            <p className="text-foreground/80 mb-4">
              Can't find what you're looking for? Here are some tips:
            </p>
            <ul className="text-left max-w-2xl mx-auto space-y-2 text-foreground/80 mb-6">
              <li className="flex items-start gap-2">
                <span>✓</span>
                <span>Try different search terms in the search bar above</span>
              </li>
              <li className="flex items-start gap-2">
                <span>✓</span>
                <span>Check all sections using the quick navigation buttons</span>
              </li>
              <li className="flex items-start gap-2">
                <span>✓</span>
                <span>Experiment with the system - it's designed to be user-friendly!</span>
              </li>
              <li className="flex items-start gap-2">
                <span>✓</span>
                <span>Contact your system administrator for additional support</span>
              </li>
            </ul>
          </div>

        </div>
      </div>
    </div>
  )
}
