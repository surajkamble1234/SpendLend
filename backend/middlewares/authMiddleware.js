import jwt from "jsonwebtoken";

export const authMiddleware = (req, res, next, deps = {}) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Authorization token is required" });
  }

  const token = authHeader.split(" ")[1];

  try {
    const verify = deps.verify || jwt.verify;
    const secret = deps.secret !== undefined ? deps.secret : process.env.JWT_SECRET;
    const decoded = verify(token, secret);
    req.user = { id: decoded.id, email: decoded.email };
    return next();
  } catch (error) {
    return res.status(401).json({ message: "Invalid or expired token" });
  }
};
