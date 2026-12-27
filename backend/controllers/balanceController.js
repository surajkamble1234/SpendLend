import {
  applyPaymentsToBalances,
  calculateGroupBalances,
  decimalToPaise,
  getGroupBalanceData,
} from "../models/balanceModel.js";
import { toCalculationPayment } from "../models/paymentModel.js";

const parsePositiveInteger = (value) => {
  const valueText = String(value);
  if (!/^\d+$/.test(valueText)) {
    return null;
  }
  const number = Number(valueText);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
};

export const getGroupBalances = async (req, res, next, deps = {}) => {
  try {
    const groupId = parsePositiveInteger(req.params.id);
    if (groupId === null) {
      // Match existing group route behavior (middleware treats invalid as not found)
      return res.status(404).json({ message: "Group not found" });
    }

    const loadBalanceData = deps.getGroupBalanceData || getGroupBalanceData;
    const data = await loadBalanceData(groupId);
    const expenseBalances = calculateGroupBalances({
      groupId,
      totalGroupExpensesPaise: decimalToPaise(data.totalGroupExpenses),
      currentMembers: data.currentMembers,
      involvedUsers: data.involvedUsers,
      paidByUserRows: data.paidByUserRows,
      shareByUserRows: data.shareByUserRows,
    });
    const result = applyPaymentsToBalances({
      groupId,
      balances: expenseBalances,
      payments: data.payments.map(toCalculationPayment),
      totalGroupExpenses: expenseBalances.totalGroupExpenses,
    });

    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
};
