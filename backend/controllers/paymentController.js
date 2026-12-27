import {
  formatPaymentForApi,
  getGroupPayments,
  recordGroupPayment as createPaymentRecord,
} from "../models/paymentModel.js";
import { parsePositiveInteger } from "../utils/expenseSplitCalculator.js";

export const getGroupPaymentHistory = async (req, res, next, deps = {}) => {
  try {
    const groupId = parsePositiveInteger(req.params.id);
    if (groupId === null) {
      return res.status(404).json({ message: "Group not found" });
    }

    const loadPayments = deps.getGroupPayments || getGroupPayments;
    const payments = await loadPayments(groupId);

    return res.status(200).json({
      groupId,
      count: payments.length,
      payments: payments.map(formatPaymentForApi),
    });
  } catch (error) {
    return next(error);
  }
};

export const createGroupPayment = async (req, res, next, deps = {}) => {
  try {
    const groupId = parsePositiveInteger(req.params.id);
    if (groupId === null) {
      return res.status(404).json({ message: "Group not found" });
    }

    const createdByUserId = parsePositiveInteger(req.user && req.user.id);
    if (createdByUserId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    const recordPayment = deps.recordGroupPayment || createPaymentRecord;
    const result = await recordPayment(
      {
        groupId,
        payload: req.body,
        createdByUserId,
      },
      deps
    );

    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    return next(error);
  }
};
