# DK POS - System Architecture Documentation

**Version:** 4.0.0  
**Date:** March 14, 2026  
**Status:** Production Ready

---

## Table of Contents

1. [System Overview](#system-overview)
2. [Technology Stack](#technology-stack)
3. [Database Architecture](#database-architecture)
4. [Security & Access Control](#security--access-control)
5. [Subscription System](#subscription-system)
6. [Data Synchronization](#data-synchronization)
7. [Multi-Branch Support](#multi-branch-support)
8. [Feature Modules](#feature-modules)
9. [Deployment Architecture](#deployment-architecture)
10. [Performance Optimization](#performance-optimization)

---

## System Overview

**DK POS** is a comprehensive Point of Sale and Business Management System designed for multi-branch retail operations in Kenya. The system provides real-time inventory management, sales tracking, purchase order management, and financial reporting.

### Key Features

- **Multi-tenant Architecture** - Complete data isolation per business
- **Offline-first Design** - Works without internet connection
- **Real-time Sync** - Instant updates across devices (Premium tier)
- **Role-based Access** - Admin, Manager, and Cashier roles
- **Multi-branch Support** - Manage multiple locations
- **Subscription Tiers** - Standard (2 branches) and Premium (unlimited)
- **Cloud & Local Storage** - Hybrid sync strategy
- **VAT Compliance** - Built-in tax calculations
- **Accountability** - Comprehensive audit trails

### System Architecture Diagram

```
┌─────────────────────────────────────────────────────────┐
│                     CLIENT LAYER                        │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐ │
│  │   Browser    │  │   Browser    │  │   Browser    │ │
│  │  (Cashier)   │  │  (Manager)   │  │   (Admin)    │ │
│  └──────────────┘  └──────────────┘  └──────────────┘ │
│         │                  │                  │         │
│         └─────────────┬────┴──────────────────┘         │
│                       │                                 │
└───────────────────────┼─────────────────────────────────┘
                        │
┌───────────────────────┼─────────────────────────────────┐
│              APPLICATION LAYER (Next.js 15)            │
│                       │                                 │
│  ┌─────────────┬──────┴────────┬──────────────┐       │
│  │  POS Page   │ Reports Page  │ Inventory    │       │
│  │  (Sales)    │ (Analytics)   │ Management   │       │
│  └─────────────┴───────────────┴──────────────┘       │
│                       │                                 │
│  ┌─────────────────────────────────────────────┐       │
│  │         Hybrid Storage Layer                │       │
│  │  ┌──────────────┐    ┌──────────────┐      │       │
│  │  │  IndexedDB   │◄──►│   Supabase   │      │       │
│  │  │   (Local)    │    │   (Cloud)    │      │       │
│  │  └──────────────┘    └──────────────┘      │       │
│  └─────────────────────────────────────────────┘       │
└─────────────────────────────────────────────────────────┘
                        │
┌───────────────────────┼─────────────────────────────────┐
│               DATA LAYER (Supabase)                     │
│                       │                                 │
│  ┌────────────────────┴─────────────────────┐          │
│  │          PostgreSQL Database              │          │
│  │  - 18 Tables (Fully Normalized)           │          │
│  │  - Row Level Security (RLS)               │          │
│  │  - Real-time Subscriptions                │          │
│  │  - Automatic Backups                      │          │
│  └───────────────────────────────────────────┘          │
└─────────────────────────────────────────────────────────┘
```

---

## Technology Stack

### Frontend

- **Framework:** Next.js 15 (React 19)
- **UI Library:** React with Tailwind CSS
- **Components:** shadcn/ui + Custom Components
- **State Management:** React Context API
- **Forms:** React Hook Form
- **Icons:** Lucide React
- **Notifications:** Sonner Toast

### Backend & Database

- **Database:** PostgreSQL (Supabase)
- **Authentication:** Supabase Auth
- **Real-time:** Supabase Realtime Channels
- **Storage:** Supabase Storage (receipts, images)
- **Local Storage:** IndexedDB (Dexie.js)

### Deployment

- **Hosting:** Vercel (Edge Network)
- **CDN:** Vercel Edge CDN
- **Domain:** Custom domain support
- **SSL:** Automatic HTTPS
- **Analytics:** Vercel Analytics

---

## Database Architecture

### Schema Overview

The system uses 18 tables organized into logical modules:

#### Core Tables

1. **users** - System users with roles and subscriptions
2. **branches** - Business locations
3. **settings** - Configuration storage

#### Inventory Management

4. **inventory** - Product catalog
5. **stock_adjustments** - Inventory changes audit

#### Purchase Management

6. **suppliers** - Vendor information
7. **purchase_orders** - PO headers
8. **purchase_order_items** - PO line items
9. **goods_received_notes** - GRN headers
10. **goods_received_items** - GRN line items
11. **supplier_payments** - Payment tracking

#### Sales Management

12. **customers** - Customer accounts with loan tracking
13. **cashier_sessions** - Shift management
14. **transactions** - Sales headers
15. **transaction_items** - Sales line items

#### Financial Management

16. **expenses** - Business expenses

#### Audit & Logging

17. **audit_log** - System audit trail
18. **subscription_log** - Subscription changes

### Data Relationships

```
users ─┬─► branches (one-to-many)
       ├─► cashier_sessions (one-to-many)
       ├─► transactions.created_by (one-to-many)
       └─► audit_log (one-to-many)

branches ─┬─► inventory (one-to-many)
          ├─► transactions (one-to-many)
          └─► expenses (one-to-many)

inventory ─┬─► transaction_items (one-to-many)
           ├─► purchase_order_items (one-to-many)
           └─► stock_adjustments (one-to-many)

suppliers ─┬─► purchase_orders (one-to-many)
           ├─► goods_received_notes (one-to-many)
           └─► supplier_payments (one-to-many)

customers ──► transactions (one-to-many)

purchase_orders ─┬─► purchase_order_items (one-to-many)
                 └─► goods_received_notes (one-to-many)

goods_received_notes ──► goods_received_items (one-to-many)

cashier_sessions ──► transactions (one-to-many)

transactions ──► transaction_items (one-to-many)
```

### Indexing Strategy

All tables include indexes on:
- `admin_id` - Multi-tenant data isolation
- `branch_id` - Multi-branch filtering
- Foreign keys - Relationship performance
- Date fields - Time-based queries
- Status fields - Workflow states

---

## Security & Access Control

### Multi-Tenant Isolation

**Row Level Security (RLS)** ensures complete data isolation:

```sql
-- Example: Users can only see their own organization's data
CREATE POLICY "tenant_isolation" ON transactions
  FOR SELECT USING (admin_id = current_setting('app.current_admin_id', true));
```

### Role-Based Access Control (RBAC)

Three distinct roles with different permissions:

#### Admin Role
- Full access to all features
- Create users and manage branches
- View all reports and analytics
- Manage subscriptions (super admin only)
- Access developer admin panel

#### Manager Role
- View all transactions and reports
- Manage inventory and suppliers
- Create purchase orders
- Cannot create users
- Cannot see other branches' data (branch-restricted)

#### Cashier Role
- Create sales transactions
- View own transactions only
- Start/end shifts
- Basic inventory lookup
- Cannot modify prices
- Cannot cancel transactions (requires manager approval)

### Session Management

Session variables are set on each request:
```javascript
// Set session variables for RLS
await supabase.rpc('set_session_variables', {
  admin_id: user.admin_id,
  user_id: user.id,
  user_role: user.role
});
```

### Password Security

- **Hashing:** bcrypt with salt rounds
- **Minimum length:** 6 characters (configurable)
- **Login attempts:** Rate-limited
- **Session timeout:** 7 days (configurable)

---

## Subscription System

### Tier Comparison

| Feature | Standard (Free) | Premium |
|---------|----------------|---------|
| **Price** | Free | Paid |
| **Branches** | 2 branches max | Unlimited |
| **Real-time Sync** | ❌ No | ✅ Yes |
| **Storage Mode** | IndexedDB only | Supabase + IndexedDB |
| **Offline Access** | ✅ Yes | ✅ Yes |
| **Multi-device** | ❌ No | ✅ Yes |
| **Cloud Backup** | ❌ No | ✅ Yes |
| **Update Speed** | Manual refresh | Instant (real-time) |
| **Data Sync** | Local only | Cloud + Local |

### Feature Enforcement

**Branch Limit Check:**
```javascript
// Check if user can create more branches
const canCreateBranch = user.has_unlimited_branches || 
  (currentBranches < user.max_branches);
```

**Storage Mode Detection:**
```javascript
function determineStorage() {
  if (!user.has_realtime_access) return 'indexeddb'; // Standard tier
  if (!isOnline()) return 'indexeddb'; // Offline
  return 'supabase'; // Premium + Online
}
```

### Subscription Management

**Developer Admin Panel** (Ctrl+Shift+D):
- View all admin users
- Upgrade/downgrade tiers
- Enable/disable real-time access
- Set branch limits
- View subscription history
- Account blocking controls

---

## Data Synchronization

### Hybrid Storage Strategy

The system uses a hybrid approach combining local and cloud storage:

#### Write Path (Creating Data)

```
User Action → IndexedDB (instant) → Background Supabase Sync
                     ↓
              UI Updates Immediately
```

#### Read Path (Loading Data)

```
Page Load → Check IndexedDB First → Display Cached Data (instant)
                     ↓
         Background Supabase Fetch → Merge with Local → Update UI
```

### Real-time Updates (Premium Only)

Supabase real-time channels for instant cross-device sync:

```javascript
// Subscribe to transaction changes
const subscription = supabase
  .channel('transactions')
  .on('postgres_changes', {
    event: 'INSERT',
    schema: 'public',
    table: 'transactions'
  }, payload => {
    // Update UI instantly with new transaction
    addTransactionToState(payload.new);
  })
  .subscribe();
```

### Conflict Resolution

1. **Optimistic UI updates** - Show changes immediately
2. **Last-write-wins** - Newest timestamp takes precedence
3. **Merge strategy** - Combines local + remote changes
4. **Rollback on error** - Revert on sync failure

### Offline Support

- **Full offline capability** - All features work without internet
- **Queue sync operations** - Pending changes synced on reconnect
- **Connection detection** - Automatic retry on reconnect
- **Status indicator** - Visual feedback for offline mode

---

## Multi-Branch Support

### Branch Management

Each branch operates independently with shared inventory:

#### Branch Administrator
- Creates branches (up to tier limit)
- Assigns users to branches
- Views cross-branch reports

#### Branch Filtering

All data filtered by `branch_id`:
```sql
SELECT * FROM transactions 
WHERE admin_id = ? AND branch_id = ?;
```

#### Cross-Branch Features

- **Inventory sharing** - Products visible across branches
- **Transfer requests** - Move stock between branches
- **Consolidated reports** - View all branches or filter by one
- **Central management** - Admin sees all branches

---

## Feature Modules

### 1. Point of Sale (POS)

**Purpose:** Fast transaction processing for cashiers

**Features:**
- Product search by name/SKU/barcode
- Shopping cart management
- Multiple payment methods (cash, M-Pesa, card, credit, split)
- Receipt generation
- Change calculation
- Shift management
- Transaction cancellation workflow

**Key Components:**
- `POSPage.jsx` - Main POS interface
- `ProductSearch.jsx` - Product picker
- `CartDisplay.jsx` - Cart items
- `PaymentDialog.jsx` - Payment processing

### 2. Inventory Management

**Purpose:** Track stock levels and product information

**Features:**
- Product CRUD operations
- Stock level monitoring
- Reorder alerts
- Category management
- Barcode generation
- Stock adjustments
- Stock transfer between branches

**Key Components:**
- `InventoryPage.jsx` - Product list
- `AddProductDialog.jsx` - Create products
- `StockAdjustmentDialog.jsx` - Adjust quantities

### 3. Purchase Management

**Purpose:** Manage supplier orders and goods receiving

**Features:**
- Supplier management
- Purchase order creation
- PO approval workflow
- Goods receiving (GRN)
- Partial receiving support
- Supplier payment tracking
- Outstanding payables

**Key Components:**
- `PurchaseOrdersPage.jsx` - PO list
- `CreatePODialog.jsx` - New purchase order
- `ReceiveGoodsDialog.jsx` - GRN creation

### 4. Sales & Customer Management

**Purpose:** Track sales and customer accounts

**Features:**
- Customer database
- Credit/loan management
- Transaction history
- Customer statements
- Payment collection
- Debt tracking
- SMS notifications

**Key Components:**
- `CustomersPage.jsx` - Customer list
- `TransactionsHistoryPage.jsx` - Transaction log
- `CustomerStatementDialog.jsx` - Account details

### 5. Financial Reports

**Purpose:** Business intelligence and analytics

**Reports:**
- Daily sales summary
- Product performance
- Cash flow statement
- Profit & loss
- Inventory valuation
- Expense breakdown
- Branch comparison
- Cashier performance

**Key Components:**
- `ReportsPage.jsx` - Main dashboard
- `SalesReportCard.jsx` - Sales metrics
- `InventoryReportCard.jsx` - Stock metrics

### 6. User Management

**Purpose:** Control system access and permissions

**Features:**
- User CRUD operations
- Role assignment
- Branch assignment
- Password reset
- Login history
- Session management
- Account blocking

**Key Components:**
- `UsersPage.jsx` - User list
- `AddUserDialog.jsx` - Create users
- `DeveloperAdminPanel.jsx` - Super admin tools

---

## Deployment Architecture

### Production Environment

**Hosting:** Vercel (Serverless)
- **Region:** Auto (Edge)
- **Build Command:** `npm run build`
- **Output Directory:** `.next`
- **Install Command:** `npm install`

**Database:** Supabase Cloud
- **Region:** AWS Singapore (closest to Kenya)
- **Plan:** Pro (production workload)
- **Connections:** Pooler enabled
- **Backups:** Daily automatic

### Environment Variables

```bash
# Supabase Configuration
NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGc...

# Optional: Analytics
NEXT_PUBLIC_VERCEL_ANALYTICS_ID=prj_xxx
```

### Build Configuration

```javascript
// next.config.mjs
export default {
  reactStrictMode: true,
  swcMinify: true,
  output: 'standalone', // Optimized for Vercel
  experimental: {
    optimizePackageImports: ['lucide-react']
  }
};
```

### Deployment Workflow

```
Developer Push → GitHub → Vercel Webhook → Build → Deploy
                                              ↓
                                   Preview URL (for testing)
                                              ↓
                                  Production URL (after approval)
```

---

## Performance Optimization

### Database Optimization

**Query Optimization:**
- Indexed all foreign keys
- Composite indexes on common filter combinations
- Partial indexes for active records
- Query result caching (5-minute TTL)

**Egress Reduction (95% savings):**
- Query limits (transactions: 500, POs: 100)
- Date filtering (last 30 days for transactions)
- Background refresh debouncing (5-minute cooldown)
- Selective refresh (high-priority stores only)
- Batch item queries (chunks of 100 IDs)

**Example:**
```javascript
// Before: Unlimited query
const { data } = await supabase.from('transactions').select('*');

// After: Optimized query
const thirtyDaysAgo = new Date();
thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

const { data } = await supabase
  .from('transactions')
  .select('*')
  .gte('created_at', thirtyDaysAgo.toISOString())
  .limit(500);
```

### Frontend Optimization

**Code Splitting:**
- Route-based splitting
- Dynamic imports for heavy components
- Tree-shaking unused code

**Asset Optimization:**
- Image optimization (Next.js Image)
- Font optimization (next/font)
- CSS purging (Tailwind)

**React Optimization:**
- Memo for expensive components
- useMemo for calculations
- useCallback for event handlers
- Virtual scrolling for large lists

### Caching Strategy

**Application Cache:**
- IndexedDB for persistent data
- Memory cache for user session
- Service worker for offline assets

**API Cache:**
- 5-minute cache for read-heavy data
- No cache for transactions (real-time)
- ETags for conditional requests

---

## Monitoring & Maintenance

### Health Checks

- Database connection pool monitoring
- API response times
- Error rate tracking
- User session analytics

### Backup Strategy

- **Database:** Daily automated backups (7-day retention)
- **User uploads:** Replicated storage
- **Audit logs:** Append-only tables
- **Disaster recovery:** Point-in-time restore

### Support & Updates

- **Bug fixes:** Hotfix deployments (< 1 hour)
- **Feature updates:** Weekly releases
- **Security patches:** Immediate deployment
- **Database migrations:** Zero-downtime migrations

---

## Security Best Practices

1. **Database:** Row Level Security enabled on all tables
2. **Authentication:** Session-based with HttpOnly cookies
3. **API:** CORS configured for production domain only
4. **Secrets:** Environment variables, never in code
5. **Audit:** All write operations logged
6. **Encryption:** HTTPS everywhere, encrypted at rest
7. **Validation:** Input sanitization on all forms
8. **Rate Limiting:** API endpoints throttled

---

## Development Guidelines

### Code Structure

```
src/
├── components/     # Reusable UI components
├── views/          # Page components
├── lib/            # Core business logic
├── utils/          # Helper functions
├── contexts/       # React contexts
├── hooks/          # Custom React hooks
└── constants/      # App constants
```

### Naming Conventions

- **Components:** PascalCase (e.g., `ProductCard.jsx`)
- **Utils:** camelCase (e.g., `formatCurrency.js`)
- **Constants:** UPPER_SNAKE_CASE (e.g., `MAX_BRANCHES`)
- **Database:** snake_case (e.g., `admin_id`)

### Testing Strategy

- Unit tests for utilities
- Integration tests for API routes
- E2E tests for critical flows (login, sales, reports)
- Manual QA before production deployment

---

## Appendix

### Database Files

- **database-setup.sql** - Complete schema creation
- **database-security.sql** - RLS policies

### Documentation Files

- **SYSTEM-ARCHITECTURE.md** - This document
- **README.md** - Project setup guide

### Useful Commands

```bash
# Start development server
npm run dev

# Build for production
npm run build

# Run database migrations
psql -f database-setup.sql
psql -f database-security.sql

# Delete admin and all data (DANGEROUS!)
SELECT * FROM cascade_delete_admin('admin-id-here');
```

---

**Last Updated:** March 14, 2026  
**Maintained by:** DK POS Development Team  
**License:** Proprietary
