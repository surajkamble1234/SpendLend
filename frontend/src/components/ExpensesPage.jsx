import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getGroupDetails } from "../api/groupApi.js";
import { createExpense, deleteExpense, getExpenseDetails, getGroupExpenses, updateExpense } from "../api/expenseApi.js";
import { getGroupBalances } from "../api/balanceApi.js";
import { getGroupPayments, recordGroupPayment } from "../api/paymentApi.js";
import { clearAuth, getToken, getUser } from "../utils/authStorage.js";
import Card from "./ui/Card.jsx";
import EmptyState from "./ui/EmptyState.jsx";

function isAuthError(error) {
  const message = error && error.message ? error.message : "";

  return (
    message === "Please log in first." ||
    message.includes("Authorization token") ||
    message.includes("Invalid or expired token")
  );
}

function isGroupUnavailableError(error) {
  const message = error && error.message ? error.message : "";
  return (
    message.includes("Group not found") ||
    message.includes("A valid group id is required") ||
    message.includes("Group id is required")
  );
}

function formatDate(value) {
  if (!value) {
    return "-";
  }

  const datePart = String(value).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);

  if (match) {
    const date = new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3])
    );
    return date.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatAmount(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    const raw = value ?? "0.00";
    return `₹${String(raw)}`;
  }

  return `₹${number.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function toPaise(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.round(number * 100);
}

function balanceTone(paise) {
  if (paise > 0) return "positive";
  if (paise < 0) return "negative";
  return "zero";
}

function balanceLabel(paise) {
  if (paise > 0) return "Gets back";
  if (paise < 0) return "Owes";
  return "Settled";
}

function formatSplitMethod(value) {
  if (value === "equal") {
    return "Equal";
  }
  if (value === "custom") {
    return "Custom";
  }
  return value || "-";
}

function todayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function createClientReference() {
  const browserCrypto = typeof globalThis !== "undefined" ? globalThis.crypto : null;
  const random =
    browserCrypto && typeof browserCrypto.randomUUID === "function"
      ? browserCrypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random()
          .toString(36)
          .slice(2)}`;
  return `settlement-${String(random).toLowerCase()}`;
}

function parsePaymentAmountPaise(value) {
  const text = String(value ?? "").trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) {
    return null;
  }

  const paise = toPaise(text);
  if (!Number.isSafeInteger(paise) || paise <= 0) {
    return null;
  }

  return paise;
}

function sortPaymentsNewestFirst(payments) {
  return [...payments].sort((a, b) => {
    const dateA = String(a && a.paymentDate ? a.paymentDate : "");
    const dateB = String(b && b.paymentDate ? b.paymentDate : "");
    const byDate = dateB.localeCompare(dateA);
    if (byDate !== 0) {
      return byDate;
    }

    const idA = Number(a && a.id ? a.id : 0);
    const idB = Number(b && b.id ? b.id : 0);
    return idB - idA;
  });
}

function formatPaymentMethod(value) {
  if (!value) {
    return "-";
  }
  if (value === "bank_transfer") {
    return "Bank transfer";
  }

  const text = String(value);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function isClientReferenceMismatchError(error) {
  const message = (
    error && error.message ? error.message : String(error || "")
  ).toLowerCase();
  return (
    message.includes("client reference") &&
    message.includes("already used") &&
    message.includes("different payment")
  );
}

function getDefaultPayerId(members, currentUserId) {
  const current = members.find((member) => Number(member.id) === Number(currentUserId));
  if (current) {
    return String(current.id);
  }
  return members[0] ? String(members[0].id) : "";
}

function ExpensesPage({ groupId, onBackToGroup, onBackToGroups, onAuthExpired }) {
  const [group, setGroup] = useState(null);
  const [members, setMembers] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [balancesData, setBalancesData] = useState(null);
  const [balancesLoading, setBalancesLoading] = useState(false);
  const [balancesError, setBalancesError] = useState("");
  const [loading, setLoading] = useState(() => Boolean(getToken()));
  const [error, setError] = useState("");
  const [groupUnavailable, setGroupUnavailable] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [currentUserRole, setCurrentUserRole] = useState("");
  const [selectedExpenseId, setSelectedExpenseId] = useState(null);
  const [expenseDetails, setExpenseDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [detailsReloadKey, setDetailsReloadKey] = useState(0);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);
  const [formMode, setFormMode] = useState("create");
  const [editingExpenseId, setEditingExpenseId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [paymentsError, setPaymentsError] = useState("");
  const [paymentStorageNotReady, setPaymentStorageNotReady] = useState(false);
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [paymentSource, setPaymentSource] = useState(null);
  const [paymentPayerId, setPaymentPayerId] = useState("");
  const [paymentReceiverId, setPaymentReceiverId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayDateString());
  const [paymentMethod, setPaymentMethod] = useState("upi");
  const [paymentNote, setPaymentNote] = useState("");
  const [paymentClientReference, setPaymentClientReference] = useState("");
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentFormError, setPaymentFormError] = useState("");
  const [paymentSuccess, setPaymentSuccess] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [expenseDate, setExpenseDate] = useState(todayDateString());
  const [paidByUserId, setPaidByUserId] = useState("");
  const [splitMethod, setSplitMethod] = useState("equal");
  const [selectedParticipantIds, setSelectedParticipantIds] = useState([]);
  const [customAmounts, setCustomAmounts] = useState({});
  const authExpiredRef = useRef(onAuthExpired);
  const loadRequestRef = useRef(0);
  const detailsRequestRef = useRef(0);
  const paymentSubmittingRef = useRef(false);
  const paymentRequestRef = useRef(0);
  const currentUser = useMemo(() => getUser(), []);

  useEffect(() => {
    authExpiredRef.current = onAuthExpired;
  }, [onAuthExpired]);

  const handleAuthFailure = useCallback(() => {
    clearAuth();
    if (authExpiredRef.current) {
      authExpiredRef.current();
    }
  }, []);

  const resetForm = useCallback((nextMembers = members) => {
    const memberList = Array.isArray(nextMembers) ? nextMembers : [];
    setTitle("");
    setDescription("");
    setAmount("");
    setCategory("");
    setExpenseDate(todayDateString());
    setPaidByUserId(getDefaultPayerId(memberList, currentUser ? currentUser.id : null));
    setSplitMethod("equal");
    setSelectedParticipantIds(memberList.map((member) => String(member.id)));
    setCustomAmounts({});
    setFormError("");
  }, [currentUser, members]);

  const closeExpenseForm = useCallback((nextMembers = members) => {
    setShowAddForm(false);
    setFormMode("create");
    setEditingExpenseId(null);
    resetForm(nextMembers);
  }, [members, resetForm]);

  const loadData = useCallback(async () => {
    const requestId = loadRequestRef.current + 1;
    loadRequestRef.current = requestId;
    const isCurrent = () => loadRequestRef.current === requestId;

    if (!groupId) {
      setGroup(null);
      setMembers([]);
      setExpenses([]);
      setCurrentUserRole("");
      setGroupUnavailable(true);
      setError("No group selected. Please select a group first.");
      setLoading(false);
      setBalancesData(null);
      setBalancesError("");
      setBalancesLoading(false);
      setPaymentHistory([]);
      setPaymentsError("");
      setPaymentsLoading(false);
      setSelectedExpenseId(null);
      setExpenseDetails(null);
      setDetailsError("");
      setDetailsLoading(false);
      return;
    }

    if (!getToken()) {
      handleAuthFailure();
      return;
    }

    setLoading(true);
    setError("");
    setGroupUnavailable(false);
    setGroup(null);
    setMembers([]);
    setExpenses([]);
    setBalancesData(null);
    setBalancesLoading(true);
    setBalancesError("");
    setPaymentHistory([]);
    setPaymentsLoading(true);
    setPaymentsError("");
    setPaymentStorageNotReady(false);

    try {
      const [groupResult, expenseResult, balanceResult, paymentResult] = await Promise.allSettled([
        getGroupDetails(groupId),
        getGroupExpenses(groupId),
        getGroupBalances(groupId),
        getGroupPayments(groupId),
      ]);

      if (!isCurrent()) {
        return;
      }

      const criticalError =
        groupResult.status === "rejected"
          ? groupResult.reason
          : expenseResult.status === "rejected"
            ? expenseResult.reason
            : null;

      if (criticalError) {
        throw criticalError;
      }

      const groupData = groupResult.value;
      const expenseData = expenseResult.value;
      const nextGroup = groupData.group || null;
      const nextMembers = Array.isArray(groupData.members) ? groupData.members : [];
      const nextExpenses = Array.isArray(expenseData.expenses) ? expenseData.expenses : [];
      setGroup(nextGroup);
      setMembers(nextMembers);
      setExpenses(nextExpenses);
      setCurrentUserRole(groupData.currentUserRole || "");
      setSelectedExpenseId((current) => {
        if (current === null) {
          return null;
        }
        const stillExists = nextExpenses.some(
          (expense) => Number(expense.id) === Number(current)
        );
        if (!stillExists) {
          setExpenseDetails(null);
          setDetailsError("The selected expense is no longer available.");
          setDetailsLoading(false);
          return null;
        }
        return current;
      });
      setPaidByUserId((current) => {
        if (current && nextMembers.some((member) => String(member.id) === String(current))) {
          return current;
        }
        return getDefaultPayerId(nextMembers, currentUser ? currentUser.id : null);
      });
      setSelectedParticipantIds((current) => {
        if (current.length > 0) {
          const valid = current.filter((id) => nextMembers.some((member) => String(member.id) === String(id)));
          if (valid.length > 0) {
            return valid;
          }
        }
        return nextMembers.map((member) => String(member.id));
      });

      if (balanceResult.status === "fulfilled") {
        setBalancesData(balanceResult.value || null);
        setBalancesError("");
      } else {
        const bErr = balanceResult.reason;
        if (isAuthError(bErr)) {
          handleAuthFailure();
          return;
        }
        setBalancesData(null);
        setBalancesError(
          bErr && bErr.message ? bErr.message : "Unable to load balances."
        );
      }

      if (paymentResult.status === "fulfilled") {
        const paymentData = paymentResult.value || {};
        setPaymentHistory(
          Array.isArray(paymentData.payments)
            ? sortPaymentsNewestFirst(paymentData.payments)
            : []
        );
        setPaymentsError("");
        setPaymentStorageNotReady(false);
      } else {
        const pErr = paymentResult.reason;
        if (isAuthError(pErr)) {
          handleAuthFailure();
          return;
        }
        const pStatus = Number(pErr && (pErr.status || pErr.statusCode));
        const pCode = pErr && pErr.code ? String(pErr.code) : "";
        if (pStatus === 503 && pCode === "PAYMENT_STORAGE_NOT_READY") {
          setPaymentHistory([]);
          setPaymentsError("");
          setPaymentStorageNotReady(true);
        } else {
          setPaymentHistory([]);
          setPaymentsError(
            pErr && pErr.message ? pErr.message : "Unable to load payment history."
          );
          setPaymentStorageNotReady(false);
        }
      }
    } catch (loadError) {
      if (!isCurrent()) {
        return;
      }

      const message =
        loadError && loadError.message
          ? loadError.message
          : "Something went wrong. Please try again.";

      if (isAuthError(loadError)) {
        handleAuthFailure();
        return;
      }

      if (isGroupUnavailableError(loadError)) {
        setGroupUnavailable(true);
      }

      setError(message);
      setBalancesData(null);
      setBalancesError("");
      setPaymentHistory([]);
      setPaymentsError("");
      setPaymentStorageNotReady(false);
    } finally {
      if (isCurrent()) {
        setLoading(false);
        setBalancesLoading(false);
        setPaymentsLoading(false);
      }
    }
  }, [groupId, handleAuthFailure, currentUser]);

  useEffect(() => {
    let active = true;

    async function run() {
      if (!active) {
        return;
      }
      await loadData();
    }

    run();

    return () => {
      active = false;
    };
  }, [loadData, reloadKey]);

  useEffect(() => {
    if (!groupId || !selectedExpenseId) {
      return;
    }

    if (!getToken()) {
      handleAuthFailure();
      return;
    }

    const requestId = detailsRequestRef.current + 1;
    detailsRequestRef.current = requestId;
    let active = true;
    const isCurrent = () => active && detailsRequestRef.current === requestId;

    async function loadDetails() {
      setDetailsLoading(true);
      setDetailsError("");

      try {
        const result = await getExpenseDetails(groupId, selectedExpenseId);
        if (!isCurrent()) {
          return;
        }
        setExpenseDetails(result || null);
      } catch (loadError) {
        if (!isCurrent()) {
          return;
        }

        const message =
          loadError && loadError.message
            ? loadError.message
            : "Something went wrong. Please try again.";

        if (isAuthError(loadError)) {
          handleAuthFailure();
          return;
        }

        if (message.includes("Expense not found") || message.includes("Valid group and expense ids")) {
          setSelectedExpenseId(null);
          setExpenseDetails(null);
          setDetailsError("This expense is no longer available. The list was refreshed.");
          setReloadKey((value) => value + 1);
          return;
        }

        setExpenseDetails(null);
        setDetailsError(message);
      } finally {
        if (isCurrent()) {
          setDetailsLoading(false);
        }
      }
    }

    loadDetails();

    return () => {
      active = false;
    };
  }, [groupId, selectedExpenseId, detailsReloadKey, handleAuthFailure]);

  function handleRetry() {
    setReloadKey((value) => value + 1);
  }

  function handleExpenseSelect(expenseId) {
    const nextId = Number(expenseId);
    if (!Number.isFinite(nextId)) {
      return;
    }
    if (formMode === "edit") {
      closeExpenseForm(members);
    }
    setShowDeleteConfirm(false);
    setDeleteError("");
    setDetailsError("");
    setExpenseDetails(null);
    setSelectedExpenseId(nextId);
  }

  function handleCloseDetails() {
    detailsRequestRef.current += 1;
    if (formMode === "edit") {
      closeExpenseForm(members);
    }
    setShowDeleteConfirm(false);
    setDeleteError("");
    setDeleting(false);
    setSelectedExpenseId(null);
    setExpenseDetails(null);
    setDetailsError("");
    setDetailsLoading(false);
  }

  const canManageExpense = useCallback((expense) => {
    if (!expense) {
      return false;
    }
    const isOwner = currentUserRole === "owner";
    const isCreator = Number(expense.created_by_user_id) === Number(currentUser ? currentUser.id : null);
    return isOwner || isCreator;
  }, [currentUser, currentUserRole]);

  function populateFormFromExpense(expense, splits) {
    const expenseSplits = Array.isArray(splits) ? splits : [];
    const participantIds = expenseSplits.map((split) => String(split.user_id));
    const nextCustomAmounts = {};
    for (const split of expenseSplits) {
      nextCustomAmounts[String(split.user_id)] = String(split.share_amount ?? "");
    }

    setTitle(expense.title ?? "");
    setDescription(expense.description ?? "");
    setAmount(expense.amount !== undefined && expense.amount !== null ? String(expense.amount) : "");
    setCategory(expense.category ?? "");
    setExpenseDate(expense.expense_date ? String(expense.expense_date).slice(0, 10) : todayDateString());
    setPaidByUserId(expense.paid_by_user_id !== undefined && expense.paid_by_user_id !== null ? String(expense.paid_by_user_id) : "");
    setSplitMethod(expense.split_method === "custom" ? "custom" : "equal");
    setSelectedParticipantIds(participantIds);
    setCustomAmounts(nextCustomAmounts);
    setFormError("");
  }

  function handleStartEdit() {
    if (!expenseDetails || !expenseDetails.expense) {
      return;
    }
    if (!canManageExpense(expenseDetails.expense)) {
      setDetailsError("You do not have permission to edit this expense.");
      return;
    }
    setShowDeleteConfirm(false);
    setDeleteError("");
    setFormSuccess("");
    setFormError("");
    setFormMode("edit");
    setEditingExpenseId(Number(expenseDetails.expense.id));
    populateFormFromExpense(expenseDetails.expense, expenseDetails.splits);
    setShowAddForm(true);
  }

  function handleCancelEdit() {
    closeExpenseForm(members);
  }

  function handleRequestDelete() {
    if (!expenseDetails || !expenseDetails.expense) {
      return;
    }
    if (!canManageExpense(expenseDetails.expense)) {
      setDetailsError("You do not have permission to delete this expense.");
      return;
    }
    if (formMode === "edit") {
      closeExpenseForm(members);
    }
    setFormError("");
    setDeleteError("");
    setShowDeleteConfirm(true);
  }

  function handleCancelDelete() {
    if (deleting) {
      return;
    }
    setShowDeleteConfirm(false);
    setDeleteError("");
  }

  async function handleConfirmDelete() {
    if (deleting) {
      return;
    }
    if (!expenseDetails || !expenseDetails.expense || selectedExpenseId === null) {
      setDeleteError("Expense details are not available.");
      return;
    }

    const targetExpenseId = Number(selectedExpenseId);
    setDeleteError("");

    try {
      setDeleting(true);
      const result = await deleteExpense(groupId, targetExpenseId);
      detailsRequestRef.current += 1;
      setShowDeleteConfirm(false);
      setSelectedExpenseId(null);
      setExpenseDetails(null);
      setDetailsError("");
      setDetailsLoading(false);
      setFormSuccess(result && result.message ? result.message : "Expense deleted successfully.");
      setReloadKey((value) => value + 1);
    } catch (deleteRequestError) {
      const message =
        deleteRequestError && deleteRequestError.message
          ? deleteRequestError.message
          : "Something went wrong. Please try again.";

      if (isAuthError(deleteRequestError)) {
        handleAuthFailure();
        return;
      }

      if (message.includes("Expense not found")) {
        detailsRequestRef.current += 1;
        setShowDeleteConfirm(false);
        setSelectedExpenseId(null);
        setExpenseDetails(null);
        setDetailsLoading(false);
        setDetailsError("This expense is no longer available. The list was refreshed.");
        setReloadKey((value) => value + 1);
        return;
      }

      if (message.includes("Only the expense creator or group owner")) {
        setDeleteError("You do not have permission to delete this expense.");
        return;
      }

      setDeleteError(message);
    } finally {
      setDeleting(false);
    }
  }

  function handleRetryDetails() {
    setDetailsReloadKey((value) => value + 1);
  }

  const memberById = useMemo(() => {
    const map = new Map();
    for (const member of members) {
      map.set(String(member.id), member);
    }
    return map;
  }, [members]);

  const balanceNameById = useMemo(() => {
    const map = new Map();
    for (const member of members) {
      map.set(Number(member.id), member.name || member.email || `User ${member.id}`);
    }
    const rows = balancesData && Array.isArray(balancesData.balances) ? balancesData.balances : [];
    for (const row of rows) {
      map.set(Number(row.userId), row.name || `User ${row.userId}`);
    }
    return map;
  }, [members, balancesData]);

  const paymentParticipantName = useCallback(
    (userId) => {
      const numericId = Number(userId);
      if (balanceNameById.has(numericId)) {
        return balanceNameById.get(numericId);
      }

      const member = memberById.get(String(userId));
      if (member) {
        return member.name || member.email || `User ${userId}`;
      }

      return `User ${userId}`;
    },
    [balanceNameById, memberById]
  );

  function handleRetryPayments() {
    setReloadKey((value) => value + 1);
  }

  function handleRecordPayment(settlement) {
    if (!settlement || paymentSubmittingRef.current || paymentStorageNotReady) {
      return;
    }

    const source = { ...settlement };
    setPaymentSource(source);
    setPaymentPayerId(
      source.fromUserId === undefined || source.fromUserId === null
        ? ""
        : String(source.fromUserId)
    );
    setPaymentReceiverId(
      source.toUserId === undefined || source.toUserId === null
        ? ""
        : String(source.toUserId)
    );
    setPaymentAmount(
      source.amount === undefined || source.amount === null ? "" : String(source.amount)
    );
    setPaymentDate(todayDateString());
    setPaymentMethod("upi");
    setPaymentNote("");
    setPaymentClientReference(createClientReference());
    setPaymentFormError("");
    setPaymentSuccess("");
    paymentRequestRef.current += 1;
    setShowPaymentForm(true);
  }

  function handleRestartPaymentIntent() {
    if (paymentSubmittingRef.current) {
      return;
    }

    setPaymentClientReference(createClientReference());
    paymentRequestRef.current += 1;
    setPaymentFormError("");
    setPaymentSuccess("");
  }

  function handleCancelPayment() {
    if (paymentSubmittingRef.current) {
      return;
    }

    paymentRequestRef.current += 1;
    setShowPaymentForm(false);
    setPaymentSource(null);
    setPaymentClientReference("");
    setPaymentAmount("");
    setPaymentNote("");
    setPaymentFormError("");
  }

  async function handleRecordPaymentSubmit(event) {
    event.preventDefault();

    if (paymentSubmittingRef.current) {
      return;
    }
    if (!groupId) {
      setPaymentFormError("No group selected. Please select a group first.");
      return;
    }
    if (!getToken()) {
      handleAuthFailure();
      return;
    }
    if (!paymentSource) {
      setPaymentFormError("Select a suggested settlement first.");
      return;
    }

    const amountPaise = parsePaymentAmountPaise(paymentAmount);
    if (amountPaise === null) {
      setPaymentFormError("Enter a positive amount with at most two decimal places.");
      return;
    }
    if (paymentStorageNotReady) {
      setPaymentFormError("Payment storage is not configured yet. Payment recording is unavailable.");
      return;
    }

    const maxPaise = parsePaymentAmountPaise(paymentSource.amount);
    if (maxPaise !== null && amountPaise > maxPaise) {
      setPaymentFormError(
        `Amount cannot exceed the suggested settlement amount (${formatAmount(paymentSource.amount)}).`
      );
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
      setPaymentFormError("Enter a valid payment date.");
      return;
    }
    if (!["cash", "upi", "bank_transfer", "card", "other"].includes(paymentMethod)) {
      setPaymentFormError("Select a valid payment method.");
      return;
    }

    const payerUserId = Number(paymentPayerId);
    const receiverUserId = Number(paymentReceiverId);
    const expectedPayer = Number(paymentSource.fromUserId);
    const expectedReceiver = Number(paymentSource.toUserId);
    if (
      !Number.isSafeInteger(payerUserId) ||
      payerUserId <= 0 ||
      !Number.isSafeInteger(receiverUserId) ||
      receiverUserId <= 0 ||
      payerUserId === receiverUserId
    ) {
      setPaymentFormError("The settlement payer and receiver are invalid.");
      return;
    }
    if (payerUserId !== expectedPayer || receiverUserId !== expectedReceiver) {
      setPaymentFormError("Payer and receiver must match the selected settlement.");
      return;
    }
    if (!paymentClientReference) {
      setPaymentFormError("This payment intent is missing its reference. Start a new payment intent.");
      return;
    }

    const requestId = paymentRequestRef.current + 1;
    paymentRequestRef.current = requestId;
    paymentSubmittingRef.current = true;
    setPaymentSubmitting(true);
    setPaymentFormError("");
    setPaymentSuccess("");

    try {
      const result = await recordGroupPayment(groupId, {
        payerUserId,
        receiverUserId,
        amountPaise,
        paymentDate,
        paymentMethod,
        note: paymentNote.trim() || null,
        clientReference: paymentClientReference,
      });

      if (paymentRequestRef.current !== requestId) {
        return;
      }

      const status = Number(result && (result.status || result.statusCode));
      const isCreated = status === 201;
      const isReplay = status === 200 && result && result.idempotent === true;
      if (!isCreated && !isReplay) {
        throw new Error("Payment was not confirmed by the server.");
      }

      setPaymentSuccess(
        isReplay
          ? "Payment was already recorded. Balances and settlements were refreshed."
          : "Payment recorded successfully."
      );
      setShowPaymentForm(false);
      setPaymentSource(null);
      setPaymentClientReference("");
      setPaymentAmount("");
      setPaymentNote("");
      setPaymentFormError("");
      setPaymentStorageNotReady(false);
      setReloadKey((value) => value + 1);
    } catch (paymentError) {
      if (paymentRequestRef.current !== requestId) {
        return;
      }
      if (isAuthError(paymentError)) {
        handleAuthFailure();
        return;
      }

      const message =
        paymentError && paymentError.message
          ? paymentError.message
          : "Unable to record payment. Please try again.";
      const status = Number(paymentError && (paymentError.status || paymentError.statusCode));
      const code = paymentError && paymentError.code ? String(paymentError.code) : "";

      if (status === 503 && code === "PAYMENT_STORAGE_NOT_READY") {
        setPaymentStorageNotReady(true);
        setShowPaymentForm(false);
        setPaymentSource(null);
        setPaymentClientReference("");
        setPaymentFormError(
          "Payment storage is not configured yet. Payment recording is unavailable until database setup is completed."
        );
      } else if (
        status === 409 &&
        (isClientReferenceMismatchError(paymentError) ||
          message.includes("Client reference already used"))
      ) {
        setPaymentFormError(
          "That client reference was already used for different payment details. No duplicate payment was created. Start a new payment intent to try again."
        );
      } else if (status === 409 && message.includes("Payment conflict")) {
        setPaymentFormError(
          "Payment could not be confirmed because balances changed. Retry with the same client reference; no duplicate payment was created."
        );
      } else {
        setPaymentFormError(message);
      }
    } finally {
      if (paymentRequestRef.current === requestId) {
        paymentSubmittingRef.current = false;
        setPaymentSubmitting(false);
      }
    }
  }

  function handleParticipantToggle(userId, checked) {
    const id = String(userId);
    setSelectedParticipantIds((current) => {
      if (checked) {
        if (current.includes(id)) {
          return current;
        }
        return [...current, id];
      }
      return current.filter((value) => value !== id);
    });
    if (!checked) {
      setCustomAmounts((current) => {
        if (!(id in current)) {
          return current;
        }
        const next = { ...current };
        delete next[id];
        return next;
      });
    }
  }

  function handleCustomAmountChange(userId, value) {
    const id = String(userId);
    setCustomAmounts((current) => ({ ...current, [id]: value }));
  }

  function validateForm() {
    const trimmedTitle = title.trim();
    const trimmedCategory = category.trim();
    const trimmedAmount = amount.trim();

    if (!trimmedTitle) return "Title is required.";
    if (trimmedTitle.length > 150) return "Title must be at most 150 characters.";
    if (description.trim().length > 255) return "Description must be at most 255 characters.";
    if (!/^\d+(\.\d{1,2})?$/.test(trimmedAmount) || Number(trimmedAmount) <= 0) {
      return "Amount must be greater than 0 and have at most 2 decimal places.";
    }
    if (!trimmedCategory) return "Category is required.";
    if (trimmedCategory.length > 50) return "Category must be at most 50 characters.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) return "A valid expense date is required.";
    if (!paidByUserId) return "Please select who paid.";
    if (!members.some((member) => String(member.id) === String(paidByUserId))) {
      return "Selected payer is not a current group member.";
    }
    if (selectedParticipantIds.length === 0) return "Select at least one participant.";
    if (selectedParticipantIds.some((id) => !memberById.has(String(id)))) {
      return "Selected participants must be current group members.";
    }
    if (splitMethod !== "equal" && splitMethod !== "custom") {
      return "Split method must be equal or custom.";
    }
    if (splitMethod === "custom") {
      let sumPaise = 0;
      const [rupees, paise = ""] = trimmedAmount.split(".");
      const totalPaise = Number(rupees) * 100 + Number(paise.padEnd(2, "0"));
      for (const id of selectedParticipantIds) {
        const raw = String(customAmounts[id] ?? "").trim();
        if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) {
          return "Enter a valid custom amount for each selected participant.";
        }
        const [r, p = ""] = raw.split(".");
        sumPaise += Number(r) * 100 + Number(p.padEnd(2, "0"));
      }
      if (sumPaise !== totalPaise) {
        return "Custom split amounts must equal the total expense amount.";
      }
    }
    return "";
  }

  async function handleCreateExpense(event) {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setFormError("");
    setFormSuccess("");

    const validationError = validateForm();
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const payload = {
      title: title.trim(),
      description: description.trim(),
      amount: amount.trim(),
      category: category.trim(),
      expenseDate,
      paidByUserId: Number(paidByUserId),
      splitMethod,
      participants: selectedParticipantIds.map((id) => Number(id)),
    };

    if (splitMethod === "custom") {
      payload.customSplits = selectedParticipantIds.map((id) => ({
        userId: Number(id),
        amount: String(customAmounts[id]).trim(),
      }));
    }

    const isEditing = formMode === "edit" && editingExpenseId !== null;

    try {
      setSubmitting(true);
      if (isEditing) {
        const result = await updateExpense(groupId, editingExpenseId, payload);
        setFormSuccess(result.message || "Expense updated successfully.");
        closeExpenseForm(members);
        setSelectedExpenseId(Number(editingExpenseId));
        setDetailsError("");
        setDetailsReloadKey((value) => value + 1);
        setReloadKey((value) => value + 1);
      } else {
        const result = await createExpense(groupId, payload);
        setFormSuccess(result.message || "Expense created successfully.");
        resetForm(members);
        setShowAddForm(false);
        setReloadKey((value) => value + 1);
      }
    } catch (submitError) {
      const message = submitError && submitError.message ? submitError.message : "Something went wrong. Please try again.";
      if (isAuthError(submitError)) {
        handleAuthFailure();
        return;
      }
      if (isEditing && message.includes("Expense not found")) {
        setDetailsError("This expense is no longer available. The list was refreshed.");
        closeExpenseForm(members);
        setSelectedExpenseId(null);
        setExpenseDetails(null);
        setReloadKey((value) => value + 1);
        return;
      }
      setFormError(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page expenses-page">
      <div className="page-heading">
        <h2>Expenses</h2>
        <p className="content-subtitle">
          {group
            ? `Expenses for ${group.name}.`
            : "View and track expenses for the selected group."}
        </p>
      </div>

      <div className="expenses-actions">
        <button
          type="button"
          className="secondary-button"
          onClick={onBackToGroup || onBackToGroups}
        >
          {onBackToGroup ? "Back to Group" : "Back to My Groups"}
        </button>
        {!loading && !error && !groupUnavailable && (
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setFormError("");
              setFormSuccess("");
              if (showAddForm && formMode === "edit") {
                handleCancelEdit();
                return;
              }
              if (showAddForm) {
                closeExpenseForm(members);
                return;
              }
              setFormMode("create");
              setEditingExpenseId(null);
              resetForm(members);
              setShowAddForm(true);
            }}
          >
            {showAddForm ? (formMode === "edit" ? "Close Edit Expense" : "Close Add Expense") : "Add Expense"}
          </button>
        )}
      </div>

      {formSuccess && <p className="message-success">{formSuccess}</p>}

      {!loading && !error && (
        <div className="balances-grid">
          <Card
            title="Group balances"
            source="Live data"
            className="balances-card"
          >
            {balancesLoading ? (
              <p className="panel-message">Loading balances...</p>
            ) : balancesError ? (
              <div>
                <p className="message-error">{balancesError}</p>
                <button type="button" className="secondary-button" onClick={handleRetry}>
                  Retry
                </button>
              </div>
            ) : !balancesData || !Array.isArray(balancesData.balances) ? (
              <EmptyState message="No balance data yet." />
            ) : (
              <>
                <p className="balances-total">
                  Total group expenses: <strong>{formatAmount(balancesData.totalGroupExpenses)}</strong>
                </p>
                {balancesData.balances.length === 0 ? (
                  <EmptyState message="No members to show balances for." />
                ) : (
                  <div className="expenses-table-wrap">
                    <table className="expenses-table balances-table">
                      <thead>
                        <tr>
                          <th>Member</th>
                          <th>Total paid</th>
                          <th>Total share</th>
                          <th>Net balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {balancesData.balances.map((row) => {
                          const netPaise = toPaise(row.netBalance);
                          const tone = balanceTone(netPaise);
                          const label = balanceLabel(netPaise);
                          const absAmount = formatAmount(Math.abs(Number(row.netBalance || 0)).toFixed(2));
                          return (
                            <tr key={row.userId}>
                              <td>
                                <span className="balance-member-name">{row.name || `User ${row.userId}`}</span>
                                {!row.isCurrentMember && (
                                  <span className="balance-former-tag">Former member</span>
                                )}
                              </td>
                              <td className="expense-amount">{formatAmount(row.totalPaid)}</td>
                              <td className="expense-amount">{formatAmount(row.totalShare)}</td>
                              <td>
                                <span className={`balance-pill balance-${tone}`}>
                                  {tone === "zero" ? "Settled" : `${label} ${absAmount}`}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </Card>

          <Card
            title="Suggested settlements"
            source="Calculated"
            className="balances-card"
          >
            {balancesLoading ? (
              <p className="panel-message">Loading settlements...</p>
            ) : balancesError ? (
              <p className="message-error">Settlements unavailable until balances load.</p>
            ) : !balancesData || !Array.isArray(balancesData.settlements) || balancesData.settlements.length === 0 ? (
              <EmptyState message="No settlements needed. Everyone is settled up." />
            ) : (
              <ul className="settlement-list">
                {balancesData.settlements.map((s, index) => {
                  const fromName = balanceNameById.get(Number(s.fromUserId)) || `User ${s.fromUserId}`;
                  const toName = balanceNameById.get(Number(s.toUserId)) || `User ${s.toUserId}`;
                  return (
                    <li className="settlement-item" key={`${s.fromUserId}-${s.toUserId}-${index}`}>
                      <span className="settlement-from">{fromName}</span>
                      <span className="settlement-arrow">owes</span>
                      <span className="settlement-to">{toName}</span>
                      <span className="settlement-amount">{formatAmount(s.amount)}</span>
                      <button
                        type="button"
                        className="secondary-button settlement-record-button"
                        onClick={() => handleRecordPayment(s)}
                        disabled={paymentSubmitting || paymentStorageNotReady}
                        title={paymentStorageNotReady ? "Payment storage setup is pending." : undefined}
                      >
                        Record Payment
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      )}

      {paymentSuccess && <p className="message-success">{paymentSuccess}</p>}

      {!loading && !error && !paymentStorageNotReady && showPaymentForm && (
        <Card title="Record Payment" source="Live form" className="payment-card">
          <form className="expense-form" onSubmit={handleRecordPaymentSubmit}>
            <div className="expense-form-grid">
              <div>
                <label htmlFor="payment-payer">Payer</label>
                <select id="payment-payer" value={paymentPayerId} disabled>
                  <option value={paymentPayerId}>
                    {paymentPayerId ? paymentParticipantName(paymentPayerId) : "No payer selected"}
                  </option>
                </select>
              </div>

              <div>
                <label htmlFor="payment-receiver">Receiver</label>
                <select id="payment-receiver" value={paymentReceiverId} disabled>
                  <option value={paymentReceiverId}>
                    {paymentReceiverId ? paymentParticipantName(paymentReceiverId) : "No receiver selected"}
                  </option>
                </select>
              </div>

              <div>
                <label htmlFor="payment-amount">Amount (₹)</label>
                <input
                  id="payment-amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={paymentAmount}
                  onChange={(event) => setPaymentAmount(event.target.value)}
                  required
                  disabled={paymentSubmitting}
                />
              </div>

              <div>
                <label htmlFor="payment-date">Payment date</label>
                <input
                  id="payment-date"
                  type="date"
                  value={paymentDate}
                  onChange={(event) => setPaymentDate(event.target.value)}
                  required
                  disabled={paymentSubmitting}
                />
              </div>

              <div>
                <label htmlFor="payment-method">Payment method</label>
                <select
                  id="payment-method"
                  value={paymentMethod}
                  onChange={(event) => setPaymentMethod(event.target.value)}
                  disabled={paymentSubmitting}
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="card">Card</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="payment-note">Note (optional)</label>
              <input
                id="payment-note"
                type="text"
                value={paymentNote}
                onChange={(event) => setPaymentNote(event.target.value)}
                maxLength={255}
                disabled={paymentSubmitting}
              />
            </div>

            <p className="expense-help-text">Retry reference: {paymentClientReference}</p>

            {paymentFormError && (
              <div>
                <p className="message-error">{paymentFormError}</p>
                {isClientReferenceMismatchError(paymentFormError) && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={handleRestartPaymentIntent}
                    disabled={paymentSubmitting}
                  >
                    Start new payment intent
                  </button>
                )}
              </div>
            )}

            <div className="expense-form-actions">
              <button type="submit" disabled={paymentSubmitting}>
                {paymentSubmitting ? "Recording..." : "Record Payment"}
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={handleCancelPayment}
                disabled={paymentSubmitting}
              >
                Cancel
              </button>
            </div>
          </form>
        </Card>
      )}

      {!loading && !error && (
        <Card title="Payment history" source="Live data" className="payment-history-card">
          {paymentsLoading ? (
            <p className="panel-message">Loading payment history...</p>
          ) : paymentStorageNotReady ? (
            <div>
              <p className="panel-message">
                Payment history is unavailable because payment database setup is pending.
              </p>
              <p className="expense-help-text">
                Payment recording will become available after database setup.
              </p>
              <div className="expenses-actions">
                <button type="button" className="secondary-button" onClick={handleRetryPayments}>
                  Retry
                </button>
              </div>
            </div>
          ) : paymentsError ? (
            <div>
              <p className="message-error">{paymentsError}</p>
              <div className="expenses-actions">
                <button type="button" className="secondary-button" onClick={handleRetryPayments}>
                  Retry
                </button>
              </div>
            </div>
          ) : paymentHistory.length === 0 ? (
            <EmptyState message="No payments recorded yet." />
          ) : (
            <div className="expenses-table-wrap">
              <table className="expenses-table payments-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Payer</th>
                    <th>Receiver</th>
                    <th className="expense-amount">Amount</th>
                    <th>Method</th>
                    <th>Note</th>
                    <th>Created by</th>
                  </tr>
                </thead>
                <tbody>
                  {paymentHistory.map((payment, index) => (
                    <tr key={`${payment.id || payment.clientReference || "payment"}-${index}`}>
                      <td>{formatDate(payment.paymentDate)}</td>
                      <td>{payment.payerName || `User ${payment.payerUserId}`}</td>
                      <td>{payment.receiverName || `User ${payment.receiverUserId}`}</td>
                      <td className="expense-amount">{formatAmount(payment.amount)}</td>
                      <td>{formatPaymentMethod(payment.paymentMethod)}</td>
                      <td>{payment.note || "-"}</td>
                      <td>
                        {payment.createdByName ||
                          (payment.createdByUserId ? `User ${payment.createdByUserId}` : "-")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {!loading && !error && selectedExpenseId !== null && (
        <Card title="Expense details" source="Live data" className="expense-details-card">
          {detailsLoading ? (
            <p className="panel-message">Loading expense details...</p>
          ) : detailsError ? (
            <div>
              <p className="message-error">{detailsError}</p>
              <div className="expenses-actions">
                <button type="button" className="secondary-button" onClick={handleRetryDetails}>
                  Retry
                </button>
                <button type="button" className="secondary-button" onClick={handleCloseDetails}>
                  Close
                </button>
              </div>
            </div>
          ) : expenseDetails && expenseDetails.expense ? (
            <>
              <div className="expense-details-grid">
                <div className="expense-detail-item">
                  <span className="expense-detail-label">Title</span>
                  <span className="expense-detail-value">{expenseDetails.expense.title || "-"}</span>
                </div>
                <div className="expense-detail-item">
                  <span className="expense-detail-label">Amount</span>
                  <span className="expense-detail-value">{formatAmount(expenseDetails.expense.amount)}</span>
                </div>
                <div className="expense-detail-item">
                  <span className="expense-detail-label">Category</span>
                  <span className="expense-detail-value">{expenseDetails.expense.category || "-"}</span>
                </div>
                <div className="expense-detail-item">
                  <span className="expense-detail-label">Date</span>
                  <span className="expense-detail-value">{formatDate(expenseDetails.expense.expense_date)}</span>
                </div>
                <div className="expense-detail-item">
                  <span className="expense-detail-label">Paid by</span>
                  <span className="expense-detail-value">
                    {expenseDetails.expense.paid_by_name || "Unknown"}
                    {expenseDetails.expense.paid_by_email ? ` (${expenseDetails.expense.paid_by_email})` : ""}
                  </span>
                </div>
                <div className="expense-detail-item">
                  <span className="expense-detail-label">Split method</span>
                  <span className="expense-detail-value">{formatSplitMethod(expenseDetails.expense.split_method)}</span>
                </div>
                <div className="expense-detail-item expense-detail-item-full">
                  <span className="expense-detail-label">Description</span>
                  <span className="expense-detail-value">{expenseDetails.expense.description || "No description."}</span>
                </div>
              </div>

              <div className="expense-splits-block">
                <p className="expense-section-label">Participant shares</p>
                {Array.isArray(expenseDetails.splits) && expenseDetails.splits.length > 0 ? (
                  <div className="expenses-table-wrap">
                    <table className="expenses-table expense-splits-table">
                      <thead>
                        <tr>
                          <th>Participant</th>
                          <th>Email</th>
                          <th>Share</th>
                        </tr>
                      </thead>
                      <tbody>
                        {expenseDetails.splits.map((split) => (
                          <tr key={split.id || `${split.user_id}-${split.share_amount}`}>
                            <td>{split.name || `User ${split.user_id}`}</td>
                            <td>{split.email || "-"}</td>
                            <td className="expense-amount">{formatAmount(split.share_amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState message="No split details available for this expense." />
                )}
              </div>

              {showDeleteConfirm && canManageExpense(expenseDetails.expense) && (
                <div className="expense-delete-confirm">
                  <p className="expense-delete-warning">
                    Are you sure you want to delete this expense? This action cannot be undone.
                  </p>
                  {deleteError && <p className="message-error">{deleteError}</p>}
                  <div className="expenses-actions">
                    <button
                      type="button"
                      className="danger-button"
                      onClick={handleConfirmDelete}
                      disabled={deleting}
                    >
                      {deleting ? "Deleting..." : "Confirm Delete"}
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={handleCancelDelete}
                      disabled={deleting}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="expenses-actions">
                {canManageExpense(expenseDetails.expense) && !showDeleteConfirm && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={handleStartEdit}
                    disabled={submitting || deleting}
                  >
                    Edit Expense
                  </button>
                )}
                {canManageExpense(expenseDetails.expense) && !showDeleteConfirm && (
                  <button
                    type="button"
                    className="danger-button"
                    onClick={handleRequestDelete}
                    disabled={submitting || deleting}
                  >
                    Delete Expense
                  </button>
                )}
                <button type="button" className="secondary-button" onClick={handleCloseDetails} disabled={deleting}>
                  Close
                </button>
              </div>
            </>
          ) : (
            <div>
              <p className="message-error">Expense details are not available.</p>
              <div className="expenses-actions">
                <button type="button" className="secondary-button" onClick={handleRetryDetails}>
                  Retry
                </button>
                <button type="button" className="secondary-button" onClick={handleCloseDetails}>
                  Close
                </button>
              </div>
            </div>
          )}
        </Card>
      )}

      {!loading && !error && showAddForm && (
        <Card title={formMode === "edit" ? "Edit Expense" : "Add Expense"} source="Live form">
          <form className="expense-form" onSubmit={handleCreateExpense}>
            <div className="expense-form-grid">
              <div>
                <label htmlFor="expense-title">Title</label>
                <input
                  id="expense-title"
                  type="text"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={150}
                  required
                  disabled={submitting}
                />
              </div>

              <div>
                <label htmlFor="expense-amount">Amount (INR)</label>
                <input
                  id="expense-amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  required
                  disabled={submitting}
                />
              </div>

              <div>
                <label htmlFor="expense-category">Category</label>
                <input
                  id="expense-category"
                  type="text"
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  maxLength={50}
                  required
                  disabled={submitting}
                />
              </div>

              <div>
                <label htmlFor="expense-date">Date</label>
                <input
                  id="expense-date"
                  type="date"
                  value={expenseDate}
                  onChange={(event) => setExpenseDate(event.target.value)}
                  required
                  disabled={submitting}
                />
              </div>

              <div>
                <label htmlFor="expense-paid-by">Paid by</label>
                <select
                  id="expense-paid-by"
                  value={paidByUserId}
                  onChange={(event) => setPaidByUserId(event.target.value)}
                  required
                  disabled={submitting || members.length === 0}
                >
                  <option value="">Select payer</option>
                  {members.map((member) => (
                    <option key={member.id} value={String(member.id)}>
                      {member.name || member.email || `User ${member.id}`}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="expense-split-method">Split method</label>
                <select
                  id="expense-split-method"
                  value={splitMethod}
                  onChange={(event) => setSplitMethod(event.target.value)}
                  disabled={submitting}
                >
                  <option value="equal">Equal</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="expense-description">Description (optional)</label>
              <input
                id="expense-description"
                type="text"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={255}
                disabled={submitting}
              />
            </div>

            <div className="expense-participants">
              <p className="expense-section-label">Participants</p>
              <p className="expense-help-text">
                Select who shares this expense. The payer can be excluded.
              </p>
              <div className="expense-participant-list">
                {members.map((member) => {
                  const id = String(member.id);
                  const checked = selectedParticipantIds.includes(id);
                  return (
                    <div className="expense-participant-row" key={id}>
                      <label className="expense-participant-label">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => handleParticipantToggle(id, event.target.checked)}
                          disabled={submitting}
                        />
                        <span>{member.name || member.email || `User ${member.id}`}</span>
                      </label>
                      {splitMethod === "custom" && checked && (
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          className="expense-share-input"
                          placeholder="Share (INR)"
                          value={customAmounts[id] ?? ""}
                          onChange={(event) => handleCustomAmountChange(id, event.target.value)}
                          disabled={submitting}
                          required
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {formError && <p className="message-error">{formError}</p>}

            <div className="expense-form-actions">
              <button type="submit" disabled={submitting || members.length === 0}>
                {submitting ? "Saving..." : formMode === "edit" ? "Update Expense" : "Create Expense"}
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={submitting}
                onClick={() => {
                  if (formMode === "edit") {
                    handleCancelEdit();
                    return;
                  }
                  closeExpenseForm(members);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <p className="panel-message">Loading expenses...</p>
      ) : error ? (
        <Card title="Unable to load expenses">
          <p className="message-error">{error}</p>
          <div className="expenses-actions">
            {!groupUnavailable && (
              <button type="button" className="secondary-button" onClick={handleRetry}>
                Retry
              </button>
            )}
            <button
              type="button"
              className="secondary-button"
              onClick={onBackToGroups}
            >
              Go to My Groups
            </button>
          </div>
        </Card>
      ) : (
        <Card
          title={group ? `${group.name} expenses` : "Group expenses"}
          source="Live data"
          className="expenses-list-card"
        >
          {expenses.length === 0 ? (
            <EmptyState message="No expenses yet. Expenses added for this group will appear here." />
          ) : (
            <div className="expenses-table-wrap">
              <table className="expenses-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Amount</th>
                    <th>Date</th>
                    <th>Paid by</th>
                    <th>Category</th>
                    <th>Split</th>
                  </tr>
                </thead>
                <tbody>
                  {expenses.map((expense) => {
                    const isSelected = Number(selectedExpenseId) === Number(expense.id);
                    return (
                      <tr
                        key={expense.id}
                        className={isSelected ? "expense-row expense-row-selected" : "expense-row"}
                        onClick={() => handleExpenseSelect(expense.id)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            handleExpenseSelect(expense.id);
                          }
                        }}
                        tabIndex={0}
                        role="button"
                        aria-pressed={isSelected}
                        aria-label={`View details for ${expense.title || "expense"}`}
                      >
                        <td>
                          <span className="expense-title">{expense.title}</span>
                          {expense.description && (
                            <span className="expense-description">
                              {expense.description}
                            </span>
                          )}
                        </td>
                        <td className="expense-amount">{formatAmount(expense.amount)}</td>
                        <td>{formatDate(expense.expense_date)}</td>
                        <td>{expense.paid_by_name || "Unknown"}</td>
                        <td>{expense.category || "-"}</td>
                        <td>
                          <span className="expense-split-badge">
                            {formatSplitMethod(expense.split_method)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

export default ExpensesPage;
