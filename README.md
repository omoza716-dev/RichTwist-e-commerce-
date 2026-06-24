# Richtwist Handcrafted E-commerce Store

A complete, production-ready e-commerce platform for "Richtwist" (formerly Bannu Store) built using Node.js, Express, SQLite (`better-sqlite3`), and vanilla client-side technologies (HTML5, CSS3, and ES6+ JavaScript).

## Tech Stack
- **Frontend**: HTML5, CSS3 (custom variables + Flexbox/Grid), Vanilla JavaScript
- **Backend**: Node.js + Express
- **Database**: SQLite (via `better-sqlite3`)
- **Session management**: SQLite-backed `express-session` cookies
- **Security**: Helmet, rate limiters, double-submit cookie-based CSRF checks

## Features
- **Automatic Product Scan**: Scans all category directories in the `bannu/` folder on server startup and inserts products into SQLite with formatted titles (ignores `logo` folder).
- **Dynamic Config**: Backend scans `bannu/logo/` on load to automatically detect and serve the logo image via the GET `/api/config` endpoint, applying branding name and logo dynamically across all pages (storefront & admin).
- **Dynamic Storefront**: Products filtering by category, search queries, loading skeletons, and interactive inline quantity controls.
- **Cart System**: Multi-item cart saved locally, automatic subtotal, standard shipping (₹50) or free shipping above ₹500, inline item additions/deletions.
- **Secure Checkout & OTP Verification**: Users are registered automatically. Includes Order review, simulated OTP displays on-screen, and a max of 3 verification attempts.
- **Order Timeline & Tracking**: Live shipment tracking timeline indicating status progression and courier details updated by the administrator in real-time.
- **Admin Panel**: Statistics metrics (total revenue, order counts), order logs tables, customer search, status updates, and courier details inputs.

## Setup Instructions

1. **Install Dependencies**
   Navigate to the project root directory and install dependencies:
   ```bash
   cd e-commerce
   npm install
   ```

2. **Initialize Database & Seed Products**
   Initialize SQLite database and scan directory folders for products:
   ```bash
   node database.js
   ```

3. **Start Web Server**
   ```bash
   node server.js
   ```

Open your browser and navigate to:
- **Storefront**: [http://localhost:3000](http://localhost:3000)
- **Admin Dashboard**: [http://localhost:3000/admin/login.html](http://localhost:3000/admin/login.html)
  - **Admin Email**: `admin@bannu.store`
  - **Admin Password**: `Bannu@Admin2026`