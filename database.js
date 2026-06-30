const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const session = require('express-session');

const dbPath = path.join(__dirname, 'database.db');
const db = new DatabaseSync(dbPath);

db.exec('PRAGMA foreign_keys = ON');

// Add transaction wrapper method
db.transaction = function(fn) {
  return function(...args) {
    db.exec('BEGIN TRANSACTION');
    try {
      const result = fn(...args);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
};

function initDb() {
  console.log('Initializing SQLite Database at:', dbPath);

  // 1. Create Tables (with cancellation_reason added to orders)
  db.exec(`
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      email TEXT,
      password_hash TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      image_path TEXT NOT NULL UNIQUE,
      price REAL NOT NULL DEFAULT 99,
      stock INTEGER NOT NULL DEFAULT 50,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      total REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Order Placed',
      otp TEXT,
      otp_attempts INTEGER DEFAULT 0,
      cancellation_reason TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(customer_id) REFERENCES customers(id)
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY(product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS order_addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      address1 TEXT NOT NULL,
      address2 TEXT,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      pin TEXT NOT NULL,
      FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS shipments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE,
      courier TEXT,
      tracking_number TEXT,
      estimated_delivery TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_status_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE
    );
  `);

  // Alter products table to add active column if not exists
  try {
    db.exec('ALTER TABLE products ADD COLUMN active INTEGER DEFAULT 1');
    console.log('Altered products table to add active column.');
  } catch (e) {
    // Column already exists
  }

  console.log('Tables verified/created successfully.');
}

function formatProductName(fileName) {
  const ext = path.extname(fileName);
  let baseName = path.basename(fileName, ext);
  baseName = baseName.replace(/[\?\-\_\(\)\+]+/g, ' ');
  baseName = baseName.replace(/\s+/g, ' ').trim();
  return baseName
    .split(' ')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function scanAndSeedProducts() {
  const bannuDir = path.join(__dirname, 'bannu');
  if (!fs.existsSync(bannuDir)) {
    console.error(`Error: bannu directory not found at ${bannuDir}`);
    return;
  }

  console.log('Scanning bannu directory for categories...');
  const items = fs.readdirSync(bannuDir, { withFileTypes: true });

  const insertProduct = db.prepare(`
    INSERT INTO products (name, category, image_path, price, stock)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(image_path) DO NOTHING
  `);

  const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.jfif'];
  let addedCount = 0;

  for (const item of items) {
    if (item.isDirectory()) {
      const categoryName = item.name;

      if (categoryName.toLowerCase() === 'logo') {
        console.log(`Skipping category folder: ${categoryName}`);
        continue;
      }

      const categoryPath = path.join(bannuDir, categoryName);
      const files = fs.readdirSync(categoryPath);

      for (const file of files) {
        const ext = path.extname(file).toLowerCase();
        if (allowedExtensions.includes(ext)) {
          const imagePath = `/bannu/${categoryName}/${file}`;
          const productName = formatProductName(file);

          const info = insertProduct.run(productName, categoryName, imagePath, 99, 50);
          if (info.changes > 0) {
            addedCount++;
          }
        }
      }
    }
  }

  console.log(`Product scanning complete. Added ${addedCount} new product entries.`);

  // --- AUTOMATIC DATABASE REPAIR & VALIDATION SECTION ---
  try {
    console.log('Running product database validation and repair...');
    const allProds = db.prepare('SELECT * FROM products').all();
    
    const normalizeName = (str) => {
      const base = path.basename(str, path.extname(str));
      return base.toLowerCase().replace(/[^a-z0-9]/g, '');
    };

    const pathMap = {};

    for (const prod of allProds) {
      const relativeImagePath = prod.image_path.startsWith('/') ? prod.image_path.slice(1) : prod.image_path;
      const fullPath = path.join(__dirname, relativeImagePath);
      const fileExists = fs.existsSync(fullPath);

      const ext = path.extname(prod.image_path).toLowerCase();
      if (!allowedExtensions.includes(ext)) {
        console.warn(`[INCORRECT EXTENSION] Product ID ${prod.id} has unsupported image extension: ${ext} (${prod.image_path})`);
      }

      if (fileExists) {
        // Path is correct. Check for duplicate image paths in the database.
        if (pathMap[prod.image_path]) {
          const duplicateId = pathMap[prod.image_path];
          console.warn(`[DUPLICATE FILENAME] Product ID ${prod.id} has duplicate image path with Product ID ${duplicateId}: ${prod.image_path}`);
          // Remove the duplicate product (keeping the first one we saw)
          db.prepare('DELETE FROM products WHERE id = ?').run(prod.id);
          console.warn(`[REPAIRED DUPLICATE] Deleted duplicate product ID ${prod.id} to avoid listing duplicates`);
        } else {
          pathMap[prod.image_path] = prod.id;
        }
      } else {
        // Path is missing/broken. Attempt repair.
        console.warn(`[MISSING FILE] File not found at path: ${prod.image_path} for product ID: ${prod.id}`);
        
        const categoryDir = path.join(__dirname, 'bannu', prod.category);
        if (fs.existsSync(categoryDir)) {
          const files = fs.readdirSync(categoryDir);
          const normalizedDbName = normalizeName(prod.image_path);
          let matchedFile = null;

          for (const file of files) {
            const fileExt = path.extname(file).toLowerCase();
            if (allowedExtensions.includes(fileExt)) {
              const normalizedDiskName = normalizeName(file);
              if (normalizedDbName.includes(normalizedDiskName) || normalizedDiskName.includes(normalizedDbName)) {
                matchedFile = file;
                break;
              }
            }
          }

          if (matchedFile) {
            const newImagePath = `/bannu/${prod.category}/${matchedFile}`;
            console.log(`[MATCH FOUND] Found matching file on disk: "${matchedFile}" for broken path "${prod.image_path}"`);
            
            // Check if this new path is already in the database
            const existing = db.prepare('SELECT id FROM products WHERE image_path = ?').get(newImagePath);
            if (existing) {
              // It would create a duplicate. Delete this broken product safely.
              db.prepare('DELETE FROM products WHERE id = ?').run(prod.id);
              console.warn(`[REPAIRED DUPLICATE] Deleted broken product ID ${prod.id} since active product ID ${existing.id} already exists for same path: ${newImagePath}`);
            } else {
              // Update path
              db.prepare('UPDATE products SET image_path = ? WHERE id = ?').run(newImagePath, prod.id);
              console.log(`[REPAIRED PATH] Updated product ID ${prod.id} image_path to: ${newImagePath}`);
              pathMap[newImagePath] = prod.id;
            }
          } else {
            console.warn(`[REPAIR FAILED] Could not find any matching file on disk for broken path: ${prod.image_path}`);
          }
        } else {
          console.warn(`[REPAIR FAILED] Category directory does not exist: ${categoryDir}`);
        }
      }
    }
  } catch (repairError) {
    console.error('Error running database validation/repair:', repairError);
  }
}

// CUSTOM SQLITE SESSION STORE FOR EXPRESS-SESSION
class SqliteSessionStore extends session.Store {
  constructor(dbInstance) {
    super();
    this.db = dbInstance;
    
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        sid TEXT PRIMARY KEY,
        sess TEXT NOT NULL,
        expired INTEGER NOT NULL
      )
    `);
    
    setInterval(() => {
      try {
        this.db.prepare('DELETE FROM sessions WHERE expired < ?').run(Date.now());
      } catch (err) {
        console.error('Session prune error:', err);
      }
    }, 60000);
  }

  get(sid, callback) {
    try {
      const row = this.db.prepare('SELECT sess FROM sessions WHERE sid = ? AND expired > ?').get(sid, Date.now());
      if (!row) return callback(null, null);
      callback(null, JSON.parse(row.sess));
    } catch (err) {
      callback(err);
    }
  }

  set(sid, sess, callback) {
    try {
      const expired = Date.now() + (sess.cookie.maxAge || 7 * 24 * 3600 * 1000);
      const sessStr = JSON.stringify(sess);
      this.db.prepare(`
        INSERT INTO sessions (sid, sess, expired)
        VALUES (?, ?, ?)
        ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expired = excluded.expired
      `).run(sid, sessStr, expired);
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  destroy(sid, callback) {
    try {
      this.db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
      callback(null);
    } catch (err) {
      callback(err);
    }
  }
}

if (require.main === module) {
  initDb();
  scanAndSeedProducts();
  console.log('Database script completed.');
}

module.exports = {
  db,
  initDb,
  scanAndSeedProducts,
  SqliteSessionStore
};
