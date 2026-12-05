const pool = require('../config/db');
const { isBcryptHash, hashPassword, encryptForVault, decryptFromVault } = require('../utils/passwordSecurity');
const auth = require('../middleware/auth');

let passwordVaultColReady = false;
const ensurePasswordVaultColumn = async () => {
  if (passwordVaultColReady) return;
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS password_vault TEXT`);
  passwordVaultColReady = true;
};

const resolveAdminPassword = (passwordVault, storedPassword) => {
  const fromVault = decryptFromVault(passwordVault);
  if (fromVault) return fromVault;
  if (storedPassword && !isBcryptHash(storedPassword)) {
    return storedPassword;
  }
  return '';
};

// GET all users (Admin only)
exports.getUsers = async (req, res) => {
  try {
    await ensurePasswordVaultColumn();
    const result = await pool.query('SELECT id, name, email, role, module_type, permissions, created_at, password, password_vault FROM users ORDER BY created_at DESC');
    const rows = result.rows.map(({ password, password_vault, ...rest }) => ({
      ...rest,
      admin_password: resolveAdminPassword(password_vault, password)
    }));
    res.json(rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
};

// POST create a new user (Admin only)
exports.createUser = async (req, res) => {
  const { name, email, password, role, module_type, permissions } = req.body;
  try {
    await ensurePasswordVaultColumn();
    const userExists = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    if (userExists.rows.length > 0) {
      return res.status(400).json({ msg: 'User already exists' });
    }

    const cleanPassword = String(password || '').trim();
    const vaultVal = encryptForVault(cleanPassword);
    const result = await pool.query(
      'INSERT INTO users (name, email, password, password_vault, role, module_type, permissions) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, name, email, role, module_type, permissions',
      [name, email, cleanPassword, vaultVal, role || 'user', module_type || null, JSON.stringify(permissions || [])]
    );

    res.json({ ...result.rows[0], admin_password: cleanPassword });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
};

// PUT update an existing user (Admin only)
exports.updateUser = async (req, res) => {
  const { name, email, password, role, module_type, permissions } = req.body;
  const { id } = req.params;

  try {
    await ensurePasswordVaultColumn();
    let result;
    if (password) {
      const cleanPassword = String(password).trim();
      const vaultVal = encryptForVault(cleanPassword);
      result = await pool.query(
        'UPDATE users SET name = $1, email = $2, password = $3, password_vault = $4, role = $5, module_type = $6, permissions = $7 WHERE id = $8 RETURNING id, name, email, role, module_type, permissions, password, password_vault',
        [name, email, cleanPassword, vaultVal, role || 'user', module_type || null, JSON.stringify(permissions || []), id]
      );
    } else {
      result = await pool.query(
        'UPDATE users SET name = $1, email = $2, role = $3, module_type = $4, permissions = $5 WHERE id = $6 RETURNING id, name, email, role, module_type, permissions, password, password_vault',
        [name, email, role || 'user', module_type || null, JSON.stringify(permissions || []), id]
      );
    }

    if (result.rows.length === 0) {
      return res.status(404).json({ msg: 'User not found' });
    }

    if (auth.clearCache) auth.clearCache();
    const { password: storedPassword, password_vault, ...rest } = result.rows[0];
    res.json({ ...rest, admin_password: resolveAdminPassword(password_vault, storedPassword) });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
};

// DELETE a user (Admin only)
exports.deleteUser = async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query('DELETE FROM users WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ msg: 'User not found' });
    }
    if (auth.clearCache) auth.clearCache();
    res.json({ msg: 'User deleted successfully' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
};

// GET all devices for a user (Admin only)
exports.getUserDevices = async (req, res) => {
  const { userId } = req.params;
  try {
    const result = await pool.query(
      'SELECT id, ip_address, user_agent, device_name, location, latitude, longitude, is_approved, last_login_at FROM user_devices WHERE user_id = $1 ORDER BY last_login_at DESC',
      [parseInt(userId, 10)]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
};

// DELETE/Logout a device (Admin only)
exports.logoutDevice = async (req, res) => {
  const { deviceId } = req.params;
  try {
    const result = await pool.query('DELETE FROM user_devices WHERE id = $1 RETURNING id', [deviceId]);
    if (result.rows.length === 0) {
      return res.status(404).json({ msg: 'Device not found' });
    }
    if (auth.clearCache) auth.clearCache();
    res.json({ msg: 'Device logged out successfully' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
};

// PUT/Approve a device (Admin only)
exports.approveDevice = async (req, res) => {
  const { deviceId } = req.params;
  try {
    const result = await pool.query(
      'UPDATE user_devices SET is_approved = true WHERE id = $1 RETURNING *',
      [deviceId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ msg: 'Device not found' });
    }
    if (auth.clearCache) auth.clearCache();
    res.json({ msg: 'Device approved successfully' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
};
