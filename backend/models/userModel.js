import pool from "../config/db.js";

export const createUser = async (name, email, password) => {
  const sqlQuery = "INSERT INTO users (name, email, password) VALUES (?, ?, ?)";
  const [result] = await pool.execute(sqlQuery, [name, email, password]);
  return result;
};

export const getUserdata = async (email) => {
  const sqlQuery = "SELECT * FROM users WHERE email = ?";
  const [rows] = await pool.execute(sqlQuery, [email]);
  return rows[0];
};

export const getUserById = async (id) => {
  const sqlQuery = "SELECT id, name, email FROM users WHERE id = ?";
  const [rows] = await pool.execute(sqlQuery, [id]);
  return rows[0];
};
