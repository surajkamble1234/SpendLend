import pool from "../config/db.js";

// Create a group and add the creator as the owner in one transaction.
export const createGroup = async (name, description, userId) => {
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const insertGroupQuery =
      "INSERT INTO spend_groups (name, description) VALUES (?, ?)";
    const [groupResult] = await connection.execute(insertGroupQuery, [
      name,
      description,
    ]);

    const insertOwnerQuery =
      "INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)";
    await connection.execute(insertOwnerQuery, [
      groupResult.insertId,
      userId,
      "owner",
    ]);

    await connection.commit();

    return {
      id: groupResult.insertId,
      name,
      description,
      ownerId: userId,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "Group transaction rollback failed:",
          rollbackError.message
        );
      }
    }
    throw error;
  } finally {
    connection.release();
  }
};

// Get groups where the logged-in user is a member.
export const getGroupsByUserId = async (userId) => {
  const sqlQuery = `
    SELECT g.id, g.name, g.description, g.created_at, g.updated_at, gm.role
    FROM spend_groups AS g
    INNER JOIN group_members AS gm ON gm.group_id = g.id
    WHERE gm.user_id = ?
    ORDER BY g.id DESC
  `;

  const [rows] = await pool.execute(sqlQuery, [userId]);
  return rows;
};

// Get one group by id. The caller must still check group membership.
export const getGroupById = async (groupId) => {
  const sqlQuery = `
    SELECT id, name, description, created_at, updated_at
    FROM spend_groups
    WHERE id = ?
  `;

  const [rows] = await pool.execute(sqlQuery, [groupId]);
  return rows[0] || null;
};

// Get group members without selecting password or password-hash fields.
export const getGroupMembers = async (groupId) => {
  const sqlQuery = `
    SELECT u.id, u.name, u.email, gm.role, gm.joined_at
    FROM group_members AS gm
    INNER JOIN users AS u ON u.id = gm.user_id
    WHERE gm.group_id = ?
    ORDER BY gm.id ASC
  `;

  const [rows] = await pool.execute(sqlQuery, [groupId]);
  return rows;
};

// Add a member. Duplicate membership is returned safely instead of crashing.
export const addGroupMember = async (groupId, userId) => {
  const sqlQuery =
    "INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)";

  try {
    const [result] = await pool.execute(sqlQuery, [groupId, userId, "member"]);

    return {
      inserted: true,
      duplicate: false,
      insertId: result.insertId,
    };
  } catch (error) {
    if (error && error.code === "ER_DUP_ENTRY") {
      return {
        inserted: false,
        duplicate: true,
        insertId: null,
      };
    }

    throw error;
  }
};

// Remove a member. The owner row is protected from accidental deletion.
export const removeGroupMember = async (groupId, userId) => {
  const sqlQuery =
    "DELETE FROM group_members WHERE group_id = ? AND user_id = ? AND role <> ?";

  const [result] = await pool.execute(sqlQuery, [groupId, userId, "owner"]);

  return {
    removed: result.affectedRows > 0,
  };
};
