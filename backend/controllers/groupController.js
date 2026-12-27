import {
  createGroup as createGroupRecord,
  getGroupsByUserId,
  getGroupById,
  getGroupMembers,
  addGroupMember as addGroupMemberRecord,
  removeGroupMember as removeGroupMemberRecord,
} from "../models/groupModel.js";
import { getUserByEmail } from "../models/userModel.js";

const parsePositiveInteger = (value) => {
  const valueText = String(value);

  if (!/^\d+$/.test(valueText)) {
    return null;
  }

  const number = Number(valueText);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
};

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export const createGroup = async (req, res, next) => {
  try {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";

    const descriptionIsInvalid =
      req.body.description !== undefined &&
      req.body.description !== null &&
      typeof req.body.description !== "string";

    if (descriptionIsInvalid) {
      return res.status(400).json({ message: "Description must be a string" });
    }

    const description =
      typeof req.body.description === "string"
        ? req.body.description.trim()
        : "";

    if (!name) {
      return res.status(400).json({ message: "Group name is required" });
    }

    if (name.length > 100) {
      return res
        .status(400)
        .json({ message: "Group name must be at most 100 characters" });
    }

    if (description.length > 255) {
      return res
        .status(400)
        .json({ message: "Description must be at most 255 characters" });
    }

    const group = await createGroupRecord(
      name,
      description || null,
      req.user.id
    );

    return res.status(201).json({
      message: "Group created successfully",
      group,
    });
  } catch (error) {
    return next(error);
  }
};

export const getUserGroups = async (req, res, next) => {
  try {
    const groups = await getGroupsByUserId(req.user.id);
    return res.status(200).json({ groups });
  } catch (error) {
    return next(error);
  }
};

export const getGroupDetails = async (req, res, next) => {
  try {
    const groupId = parsePositiveInteger(req.params.id);

    if (groupId === null) {
      return res.status(400).json({ message: "A valid group id is required" });
    }

    const group = await getGroupById(groupId);

    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    const members = await getGroupMembers(groupId);

    return res.status(200).json({
      group,
      members,
      currentUserRole: req.groupRole,
    });
  } catch (error) {
    return next(error);
  }
};

export const addGroupMember = async (req, res, next) => {
  try {
    const groupId = parsePositiveInteger(req.params.id);

    if (groupId === null) {
      return res.status(400).json({ message: "A valid group id is required" });
    }

    const email =
      typeof req.body.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";

    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ message: "A valid email is required" });
    }

    const user = await getUserByEmail(email);

    if (!user) {
      return res.status(404).json({ message: "User with that email was not found" });
    }

    const result = await addGroupMemberRecord(groupId, user.id);

    if (result.duplicate) {
      return res
        .status(409)
        .json({ message: "User is already a member of this group" });
    }

    return res.status(201).json({
      message: "Member added successfully",
      member: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: "member",
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const removeGroupMember = async (req, res, next) => {
  try {
    const groupId = parsePositiveInteger(req.params.id);
    const userId = parsePositiveInteger(req.params.userId);

    if (groupId === null || userId === null) {
      return res
        .status(400)
        .json({ message: "Valid group and user ids are required" });
    }

    const members = await getGroupMembers(groupId);
    const targetMember = members.find(
      (member) => Number(member.id) === userId
    );

    if (!targetMember) {
      return res.status(404).json({ message: "Group member not found" });
    }

    if (targetMember.role === "owner") {
      return res
        .status(403)
        .json({ message: "The group owner cannot be removed" });
    }

    const result = await removeGroupMemberRecord(groupId, userId);

    if (!result.removed) {
      return res.status(404).json({ message: "Group member not found" });
    }

    return res.status(200).json({ message: "Member removed successfully" });
  } catch (error) {
    return next(error);
  }
};
