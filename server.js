const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const csrf = require('csurf');
const path = require('path');
const fs = require('fs');

const { initDb, scanAndSeedProducts, SqliteSessionStore, db } = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

// Initialize Database & seed on startup
initDb();
scanAndSeedProducts();

// Dynamic Logo Detection
let logoUrl = '';
const logoDir = path.join(__dirname, 'bannu', 'logo');
try {
  if (fs.existsSync(logoDir)) {
    const files = fs.readdirSync(logoDir);
    const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.jfif'];
    
    // Prioritize the new brand logo if it exists in the folder
    const targetLogo = 'Gemini_Generated_Image_dghqxxdghqxxdghq.png';
    if (files.includes(targetLogo)) {
      logoUrl = `/bannu/logo/${targetLogo}`;
    } else {
      const logoFile = files.find(file => {
        const ext = path.extname(file).toLowerCase();
        return allowedExtensions.includes(ext);
      });
      if (logoFile) {
        logoUrl = `/bannu/logo/${logoFile}`;
      } else {
        console.warn('Warning: No logo image file found in bannu/logo/');
      }
    }
  } else {
    console.warn(`Warning: Logo directory does not exist at ${logoDir}`);
  }
} catch (error) {
  console.error('Error scanning logo directory:', error);
}

// 1. Security Headers (Helmet) with customized CSP
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
        scriptSrcAttr: ["'unsafe-inline'"], // Allow inline event handlers (like onclick)
        styleSrc: ["'self'", "'unsafe-inline'", "fonts.googleapis.com", "cdnjs.cloudflare.com"], // Allow FontAwesome styles
        fontSrc: ["'self'", "fonts.gstatic.com", "cdnjs.cloudflare.com"], // Allow FontAwesome fonts
        imgSrc: ["'self'", "data:", "/bannu/", "*"],
        connectSrc: ["'self'"]
      }
    }
  })
);

// 2. Request Parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// 3. Persistent Sessions using custom SqliteSessionStore
app.use(
  session({
    store: new SqliteSessionStore(db),
    secret: 'richtwist-super-secret-key-12345-secure-cookie',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: false, // Set to true in production over HTTPS
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
    }
  })
);

// 4. CSRF Protection
const csrfProtection = csrf({ cookie: false });

// 5. Serve static files
app.use(express.static(path.join(__dirname, 'public')));
app.use('/bannu', express.static(path.join(__dirname, 'bannu')));

// 6. Expose Config Endpoint (Returns Brand, Dynamic Logo, and CSRF Token)
app.get('/api/config', csrfProtection, (req, res) => {
  res.json({
    storeName: 'Richtwist',
    logoUrl: logoUrl,
    csrfToken: req.csrfToken()
  });
});

// 7. Register Routes
app.use('/api/products', require('./routes/products')); // Public catalog
app.use('/api/auth', csrfProtection, require('./routes/auth'));
app.use('/api/orders', csrfProtection, require('./routes/orders'));
app.use('/api/admin', csrfProtection, require('./routes/admin'));

// Error handling for CSRF
app.use((err, req, res, next) => {
  if (err.code === 'EBADCSRFTOKEN') {
    res.status(403).json({ error: 'Session expired or invalid form request. Please reload.' });
  } else {
    next(err);
  }
});

// Start Server
app.listen(PORT, () => {
  console.log('Server is running at http://localhost:3000');
  console.log('Unified login at http://localhost:3000/login.html');
});
