export const notFoundHandler = (req, res) => {
  res.status(404).json({ message: "Route not found" });
};

export const errorHandler = (err, req, res, next) => {
  console.error("Unhandled error:", err.message);

  if (err && err.code === "ER_DUP_ENTRY") {
    return res.status(409).json({ message: "Email is already registered" });
  }

  const status = err.statusCode || 500;
  const message = status === 500 ? "Internal server error" : err.message;
  return res.status(status).json({ message });
};
