export const notFoundHandler = (req, res) => {
  res.status(404).json({ message: "Route not found" });
};

export const errorHandler = (err, req, res, next) => {
  console.error("Unhandled error:", err.message);

  // Prevent "Cannot set headers after they are sent" if the response
  // was already partially written by an earlier handler.
  if (res.headersSent) {
    return next(err);
  }

  if (err && err.code === "ER_DUP_ENTRY") {
    const constraint = String(err.constraint || "");
    const sqlMessage = String(err.sqlMessage || "");
    const errMessage = String(err.message || "");
    const details = `${constraint} ${sqlMessage} ${errMessage}`.toLowerCase();
    const isEmailDuplicate =
      details.includes("users.email") ||
      details.includes("for key 'email'") ||
      details.includes("for key `email`") ||
      details.includes(".email") ||
      details.includes("'email'") ||
      details.includes("`email`");

    if (isEmailDuplicate) {
      return res.status(409).json({ message: "Email is already registered" });
    }

    return res.status(409).json({ message: "Duplicate record conflict" });
  }

  const status = err.statusCode || 500;
  const message = status === 500 ? "Internal server error" : err.message;
  const payload = { message };
  if (err && err.code && status !== 500) {
    payload.code = err.code;
  }
  return res.status(status).json(payload);
};
