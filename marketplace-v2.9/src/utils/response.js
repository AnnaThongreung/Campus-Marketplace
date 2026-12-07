function ok(res, data = null, message = 'OK', status = 200) {
  return res.status(status).json({ success: true, message, data });
}

function fail(res, status, message, details = null) {
  return res.status(status).json({ success: false, message, details });
}

module.exports = { ok, fail };
