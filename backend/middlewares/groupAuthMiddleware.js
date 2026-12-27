const parseGroupId = (rawGroupId) => {
  const groupIdText = String(rawGroupId);

  if (!/^\d+$/.test(groupIdText)) {
    return null;
  }

  const groupId = Number(groupIdText);
  return Number.isSafeInteger(groupId) && groupId > 0 ? groupId : null;
};

const getGroupRoleForUser = async (groupId, userId, deps = {}) => {
  const sqlQuery = `
    SELECT role
    FROM group_members
    WHERE group_id = ? AND user_id = ?
  `;

  const pool = deps.pool || (await import("../config/db.js")).default;
  const [rows] = await pool.execute(sqlQuery, [groupId, userId]);
  return rows.length > 0 ? rows[0].role : null;
};

const sendGroupNotFound = (res) => {
  return res.status(404).json({ message: "Group not found" });
};

export const requireGroupMember = async (req, res, next, deps = {}) => {
  const groupId = parseGroupId(req.params.id);

  if (groupId === null) {
    return sendGroupNotFound(res);
  }

  try {
    const loadGroupRole = deps.getGroupRoleForUser || getGroupRoleForUser;
    const role = await loadGroupRole(groupId, req.user.id, deps);

    if (!role) {
      return sendGroupNotFound(res);
    }

    req.groupRole = role;
    return next();
  } catch (error) {
    return next(error);
  }
};

export const requireGroupOwner = async (req, res, next, deps = {}) => {
  const groupId = parseGroupId(req.params.id);

  if (groupId === null) {
    return sendGroupNotFound(res);
  }

  try {
    const loadGroupRole = deps.getGroupRoleForUser || getGroupRoleForUser;
    const role = await loadGroupRole(groupId, req.user.id, deps);

    if (!role) {
      return sendGroupNotFound(res);
    }

    if (role !== "owner") {
      return res.status(403).json({ message: "Only group owners can perform this action" });
    }

    req.groupRole = role;
    return next();
  } catch (error) {
    return next(error);
  }
};
