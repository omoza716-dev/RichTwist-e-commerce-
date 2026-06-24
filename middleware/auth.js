function requireCustomer(req, res, next) {
  if (req.session && req.session.customer) {
    next();
  } else {
    res.status(401).json({ error: 'Customer login required' });
  }
}

function requireAdmin(req, res, next) {
  if (req.session && req.session.admin) {
    next();
  } else {
    res.status(401).json({ error: 'Admin login required' });
  }
}

module.exports = {
  requireCustomer,
  requireAdmin
};