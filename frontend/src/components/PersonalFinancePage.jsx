import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  confirmPersonalImport,
  createPersonalCategory,
  createPersonalTransaction,
  deletePersonalCategory,
  deletePersonalTransaction,
  getPersonalCategories,
  getPersonalSummary,
  getPersonalTransaction,
  getPersonalTransactions,
  updatePersonalCategory,
  updatePersonalTransaction,
} from "../api/personalFinanceApi.js";
import { API_BASE_URL } from "../api/config.js";
import { clearAuth, getToken } from "../utils/authStorage.js";
import Card from "./ui/Card.jsx";
import EmptyState from "./ui/EmptyState.jsx";

const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "card", label: "Card" },
  { value: "other", label: "Other" },
];

const MAX_SAFE_PAISE = "9007199254740991";

function isAuthErrorMessage(message) {
  return (
    message === "Please log in first." ||
    message.includes("Authorization token") ||
    message.includes("Invalid or expired token")
  );
}

function todayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function currentMonthString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function formatAmount(amountPaise) {
  const text = String(amountPaise ?? "0").trim();
  const digits = /^\d+$/.test(text) ? text : "0";
  const padded = digits.padStart(3, "0");
  const rupees = padded.slice(0, -2).replace(/^0+(?=\d)/, "");
  const paise = padded.slice(-2);
  const rupeesWithCommas = rupees.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `₹${rupeesWithCommas}.${paise}`;
}

function formatSignedAmount(amountPaise) {
  const numeric = Number(amountPaise ?? 0);
  const sign = numeric < 0 ? "-" : "";
  return `${sign}${formatAmount(Math.abs(numeric))}`;
}

function formatDate(value) {
  if (!value) return "-";
  const datePart = String(value).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (match) {
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function formatPaymentMethod(value) {
  if (!value) return "-";
  const found = PAYMENT_METHODS.find((method) => method.value === value);
  if (found) return found.label;
  const text = String(value);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function isValidDateString(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [yearText, monthText, dayText] = value.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (year < 1000) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function isSafePaiseString(paiseText) {
  if (!/^\d+$/.test(paiseText)) return false;
  if (paiseText.length > MAX_SAFE_PAISE.length) return false;
  if (paiseText.length < MAX_SAFE_PAISE.length) return true;
  return paiseText <= MAX_SAFE_PAISE;
}

function rupeesToPaise(amountText) {
  const trimmed = String(amountText ?? "").trim();
  if (!trimmed) {
    return { error: "Amount is required." };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return { error: "Enter a valid amount in rupees (up to 2 decimal places)." };
  }

  const [rupeesPart, fractionPart = ""] = trimmed.split(".");
  const normalizedRupees = rupeesPart.replace(/^0+(?=\d)/, "");
  const fraction = (fractionPart + "00").slice(0, 2);
  const paiseText = `${normalizedRupees}${fraction}`.replace(/^0+(?=\d)/, "");

  if (!/^\d+$/.test(paiseText) || /^0+$/.test(paiseText)) {
    return { error: "Amount must be greater than zero." };
  }
  if (!isSafePaiseString(paiseText)) {
    return { error: "Amount is too large." };
  }

  return { value: Number(paiseText), text: paiseText };
}

function paiseToRupeesInput(amountPaise) {
  const text = String(amountPaise ?? "").trim();
  if (!/^\d+$/.test(text)) return "";
  const padded = text.padStart(3, "0");
  const rupees = padded.slice(0, -2).replace(/^0+(?=\d)/, "");
  const paise = padded.slice(-2);
  if (paise === "00") return rupees;
  if (paise.endsWith("0")) return `${rupees}.${paise.slice(0, 1)}`;
  return `${rupees}.${paise}`;
}

function normalizeText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function PersonalFinancePage({ onAuthExpired }) {
  const [type, setType] = useState("expense");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [transactionDate, setTransactionDate] = useState(todayDateString());
  const [paymentMethod, setPaymentMethod] = useState("upi");
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");

  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoriesError, setCategoriesError] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [addingCategory, setAddingCategory] = useState(false);

  const [transactions, setTransactions] = useState([]);
  const [transactionsLoading, setTransactionsLoading] = useState(false);
  const [transactionsError, setTransactionsError] = useState("");
  const [monthFilter, setMonthFilter] = useState(currentMonthString());

  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState("");

  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");
  const [listSuccess, setListSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const catRequestRef = useRef(0);
  const txRequestRef = useRef(0);
  const summaryRequestRef = useRef(0);

  const [editingTransactionId, setEditingTransactionId] = useState(null);
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState("");
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const [deletingTransactionId, setDeletingTransactionId] = useState(null);
  const [deleteError, setDeleteError] = useState("");

  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [editingCategoryName, setEditingCategoryName] = useState("");
  const [categoryActionLoading, setCategoryActionLoading] = useState(false);
  const [categoryActionError, setCategoryActionError] = useState("");
  const [categoryDeleteConfirmId, setCategoryDeleteConfirmId] = useState(null);

  const [importFile, setImportFile] = useState(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState("");
  const [importSuccess, setImportSuccess] = useState("");
  const [previewData, setPreviewData] = useState(null);
  const [previewTruncated, setPreviewTruncated] = useState(false);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  const [confirmResult, setConfirmResult] = useState(null);
  const importRef = useRef(false);
  const fileInputRef = useRef(null);
  const selectedFileRef = useRef(null);

  useEffect(() => {
    importRef.current = importLoading;
  }, [importLoading]);

  const handleAuthFailure = useCallback(() => {
    clearAuth();
    if (onAuthExpired) {
      onAuthExpired();
    }
  }, [onAuthExpired]);

  const handleApiError = useCallback(
    (error, fallbackMessage) => {
      const message = error && error.message ? error.message : fallbackMessage;
      if (isAuthErrorMessage(message)) {
        handleAuthFailure();
        return { handledAuth: true, message };
      }
      return { handledAuth: false, message };
    },
    [handleAuthFailure]
  );

  const loadCategories = useCallback(async (selectedType) => {
    const requestId = catRequestRef.current + 1;
    catRequestRef.current = requestId;

    if (!getToken()) {
      handleAuthFailure();
      return;
    }

    setCategoriesLoading(true);
    setCategoriesError("");
    try {
      const result = await getPersonalCategories(selectedType);
      if (catRequestRef.current !== requestId) return;
      setCategories(Array.isArray(result.categories) ? result.categories : []);
    } catch (error) {
      if (catRequestRef.current !== requestId) return;
      const handled = handleApiError(error, "Unable to load categories.");
      if (!handled.handledAuth) {
        setCategories([]);
        setCategoriesError(handled.message);
      }
    } finally {
      if (catRequestRef.current === requestId) {
        setCategoriesLoading(false);
      }
    }
  }, [handleApiError, handleAuthFailure]);

  const loadTransactions = useCallback(async (selectedMonth) => {
    const requestId = txRequestRef.current + 1;
    txRequestRef.current = requestId;

    if (!getToken()) {
      handleAuthFailure();
      return;
    }

    setTransactionsLoading(true);
    setTransactionsError("");
    try {
      const filters = {};
      if (selectedMonth) {
        filters.month = selectedMonth;
      }
      const result = await getPersonalTransactions(filters);
      if (txRequestRef.current !== requestId) return;
      setTransactions(Array.isArray(result.transactions) ? result.transactions : []);
    } catch (error) {
      if (txRequestRef.current !== requestId) return;
      const handled = handleApiError(error, "Unable to load transactions.");
      if (!handled.handledAuth) {
        setTransactions([]);
        setTransactionsError(handled.message);
      }
    } finally {
      if (txRequestRef.current === requestId) {
        setTransactionsLoading(false);
      }
    }
  }, [handleApiError, handleAuthFailure]);

  const loadSummary = useCallback(
    async (selectedMonth) => {
      await Promise.resolve();
      const requestId = summaryRequestRef.current + 1;
      summaryRequestRef.current = requestId;

      if (!getToken()) {
        handleAuthFailure();
        return;
      }
      if (!selectedMonth) {
        setSummary(null);
        setSummaryError("");
        setSummaryLoading(false);
        return;
      }

      setSummaryLoading(true);
      setSummaryError("");
      try {
        const result = await getPersonalSummary(selectedMonth);
        if (summaryRequestRef.current !== requestId) return;
        setSummary(result);
      } catch (error) {
        if (summaryRequestRef.current !== requestId) return;
        const handled = handleApiError(error, "Unable to load monthly summary.");
        if (!handled.handledAuth) {
          setSummary(null);
          setSummaryError(handled.message);
        }
      } finally {
        if (summaryRequestRef.current === requestId) {
          setSummaryLoading(false);
        }
      }
    },
    [handleApiError, handleAuthFailure]
  );

  useEffect(() => {
    if (!getToken()) {
      handleAuthFailure();
      return;
    }
    let active = true;
    const requestId = catRequestRef.current + 1;
    catRequestRef.current = requestId;
    getPersonalCategories(type)
      .then((result) => {
        if (!active || catRequestRef.current !== requestId) return;
        setCategories(Array.isArray(result.categories) ? result.categories : []);
        setCategoriesError("");
      })
      .catch((error) => {
        if (!active || catRequestRef.current !== requestId) return;
        const handled = handleApiError(error, "Unable to load categories.");
        if (!handled.handledAuth) {
          setCategories([]);
          setCategoriesError(handled.message);
        }
      })
      .finally(() => {
        if (active && catRequestRef.current === requestId) {
          setCategoriesLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [type, handleApiError, handleAuthFailure]);

  useEffect(() => {
    if (!getToken()) {
      handleAuthFailure();
      return;
    }
    let active = true;
    const requestId = txRequestRef.current + 1;
    txRequestRef.current = requestId;
    const filters = monthFilter ? { month: monthFilter } : {};
    getPersonalTransactions(filters)
      .then((result) => {
        if (!active || txRequestRef.current !== requestId) return;
        setTransactions(Array.isArray(result.transactions) ? result.transactions : []);
        setTransactionsError("");
      })
      .catch((error) => {
        if (!active || txRequestRef.current !== requestId) return;
        const handled = handleApiError(error, "Unable to load transactions.");
        if (!handled.handledAuth) {
          setTransactions([]);
          setTransactionsError(handled.message);
        }
      })
      .finally(() => {
        if (active && txRequestRef.current === requestId) {
          setTransactionsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [monthFilter, handleApiError, handleAuthFailure]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        loadSummary(monthFilter);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [monthFilter, loadSummary]);

  const resetForm = useCallback((nextType = type) => {
    setType(nextType);
    setAmount("");
    setCategoryId("");
    setTransactionDate(todayDateString());
    setPaymentMethod("upi");
    setDescription("");
    setNote("");
    setFormError("");
    setEditError("");
    setEditingTransactionId(null);
  }, [type]);

  function handleTypeChange(nextType) {
    setType(nextType);
    setCategoryId("");
    setFormError("");
    setFormSuccess("");
    setEditError("");
    setEditingCategoryId(null);
    setEditingCategoryName("");
    setCategoryActionError("");
    setCategoryDeleteConfirmId(null);
    setListSuccess("");
  }

  async function handleAddCategory() {
    if (addingCategory) return;
    setCategoryActionError("");
    setListSuccess("");

    const name = normalizeText(newCategoryName);
    if (!name) {
      setCategoryActionError("Category name is required to add a category.");
      return;
    }
    if (name.length > 50) {
      setCategoryActionError("Category name must be at most 50 characters.");
      return;
    }

    setAddingCategory(true);
    try {
      const result = await createPersonalCategory({ name, type });
      const created = result && result.category ? result.category : null;
      await loadCategories(type);
      if (created && created.id !== undefined && created.id !== null) {
        setCategoryId(String(created.id));
      }
      setNewCategoryName("");
      setListSuccess(result && result.message ? result.message : "Category added.");
    } catch (error) {
      const handled = handleApiError(error, "Unable to add category.");
      if (!handled.handledAuth) {
        setCategoryActionError(handled.message);
      }
    } finally {
      setAddingCategory(false);
    }
  }

  async function handleEditClick(transactionId) {
    if (editLoading || submittingRef.current) return;
    setFormError("");
    setFormSuccess("");
    setEditError("");
    setEditLoading(true);
    try {
      const result = await getPersonalTransaction(transactionId);
      const tx = result && result.transaction ? result.transaction : null;
      if (!tx) {
        setEditError("Transaction not found.");
        return;
      }
      const nextType = tx.type === "income" ? "income" : "expense";
      setEditingTransactionId(tx.id);
      setType(nextType);
      setAmount(paiseToRupeesInput(tx.amountPaise));
      setTransactionDate(
        tx.transactionDate ? String(tx.transactionDate).slice(0, 10) : todayDateString()
      );
      setPaymentMethod(tx.paymentMethod || "");
      setDescription(tx.description || "");
      setNote(tx.note || "");
      setCategoryId(
        tx.categoryId !== null && tx.categoryId !== undefined ? String(tx.categoryId) : ""
      );
    } catch (error) {
      const handled = handleApiError(error, "Unable to load transaction for editing.");
      if (!handled.handledAuth) {
        setEditError(handled.message);
      }
    } finally {
      setEditLoading(false);
    }
  }

  function handleCancelEdit() {
    if (submittingRef.current) return;
    resetForm(type);
    setFormSuccess("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submittingRef.current) return;

    setFormError("");
    setFormSuccess("");
    setEditError("");
    setListSuccess("");
    setDeleteError("");

    const amountResult = rupeesToPaise(amount);
    if (amountResult.error) {
      setFormError(amountResult.error);
      return;
    }

    if (!isValidDateString(transactionDate)) {
      setFormError("Please enter a valid transaction date.");
      return;
    }

    if (type !== "income" && type !== "expense") {
      setFormError("Please select a valid transaction type.");
      return;
    }

    const selectedCategoryId = normalizeText(categoryId);
    let categoryIdPayload = null;
    if (selectedCategoryId) {
      if (!/^\d+$/.test(selectedCategoryId)) {
        setFormError("Please select a valid category.");
        return;
      }
      const matched = categories.find((category) => String(category.id) === selectedCategoryId);
      if (!matched) {
        setFormError("Please select a category that matches the transaction type.");
        return;
      }
      categoryIdPayload = Number(selectedCategoryId);
    }

    const method = normalizeText(paymentMethod);
    const allowedMethods = new Set(PAYMENT_METHODS.map((item) => item.value));
    if (method && !allowedMethods.has(method)) {
      setFormError("Please select a valid payment method.");
      return;
    }

    const descriptionValue = normalizeText(description);
    const noteValue = normalizeText(note);
    if (descriptionValue.length > 255) {
      setFormError("Description must be at most 255 characters.");
      return;
    }
    if (noteValue.length > 255) {
      setFormError("Note must be at most 255 characters.");
      return;
    }

    const payload = {
      type,
      categoryId: categoryIdPayload,
      amountPaise: amountResult.value,
      transactionDate,
      description: descriptionValue || null,
      paymentMethod: method || null,
      note: noteValue || null,
    };

    submittingRef.current = true;
    setSubmitting(true);
    try {
      let result;
      if (editingTransactionId !== null) {
        result = await updatePersonalTransaction(editingTransactionId, payload);
      } else {
        result = await createPersonalTransaction(payload);
      }
      await Promise.all([loadTransactions(monthFilter), loadSummary(monthFilter)]);
      resetForm(type);
      setFormSuccess(
        result && result.message
          ? result.message
          : editingTransactionId !== null
            ? "Transaction updated successfully."
            : "Transaction saved successfully."
      );
    } catch (error) {
      const handled = handleApiError(error, "Unable to save transaction.");
      if (!handled.handledAuth) {
        setFormError(handled.message);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function handleRequestDeleteTransaction(transactionId) {
    if (submitting || editLoading || deletingTransactionId !== null) return;
    setFormError("");
    setFormSuccess("");
    setEditError("");
    setListSuccess("");
    setDeleteError("");
    setDeleteConfirmId(transactionId);
  }

  function handleCancelDeleteTransaction() {
    if (deletingTransactionId !== null) return;
    setDeleteConfirmId(null);
    setDeleteError("");
  }

  async function handleConfirmDeleteTransaction(transactionId) {
    if (deletingTransactionId !== null) return;
    setDeletingTransactionId(transactionId);
    setDeleteError("");
    setListSuccess("");
    try {
      const result = await deletePersonalTransaction(transactionId);
      setDeleteConfirmId(null);
      if (editingTransactionId === transactionId) {
        resetForm(type);
      }
      await Promise.all([loadTransactions(monthFilter), loadSummary(monthFilter)]);
      setListSuccess(result && result.message ? result.message : "Transaction deleted successfully.");
    } catch (error) {
      const handled = handleApiError(error, "Unable to delete transaction.");
      if (!handled.handledAuth) {
        setDeleteError(handled.message);
      }
    } finally {
      setDeletingTransactionId(null);
    }
  }

  function handleStartEditCategory(category) {
    if (categoryActionLoading || deletingTransactionId !== null) return;
    setFormError("");
    setFormSuccess("");
    setListSuccess("");
    setCategoryActionError("");
    setCategoryDeleteConfirmId(null);
    setEditingCategoryId(category.id);
    setEditingCategoryName(category.name);
  }

  function handleCancelEditCategory() {
    if (categoryActionLoading) return;
    setEditingCategoryId(null);
    setEditingCategoryName("");
    setCategoryActionError("");
  }

  async function handleSaveCategory(categoryId) {
    if (categoryActionLoading) return;
    const name = normalizeText(editingCategoryName);
    if (!name) {
      setCategoryActionError("Category name is required.");
      return;
    }
    if (name.length > 50) {
      setCategoryActionError("Category name must be at most 50 characters.");
      return;
    }

    setCategoryActionLoading(true);
    setCategoryActionError("");
    setListSuccess("");
    try {
      const result = await updatePersonalCategory(categoryId, { name });
      setEditingCategoryId(null);
setEditingCategoryName("");
      await Promise.all([
        loadCategories(type),
        loadTransactions(monthFilter),
        loadSummary(monthFilter),
      ]);
      setListSuccess(result && result.message ? result.message : "Category updated successfully.");
    } catch (error) {
      const handled = handleApiError(error, "Unable to update category.");
      if (!handled.handledAuth) {
        setCategoryActionError(handled.message);
      }
    } finally {
      setCategoryActionLoading(false);
    }
  }

  function handleRequestDeleteCategory(categoryId) {
    if (categoryActionLoading || deletingTransactionId !== null) return;
    setFormError("");
    setFormSuccess("");
    setListSuccess("");
    setCategoryActionError("");
    if (editingCategoryId === categoryId) {
      handleCancelEditCategory();
    }
    setCategoryDeleteConfirmId(categoryId);
  }

  function handleCancelDeleteCategory() {
    if (categoryActionLoading) return;
    setCategoryDeleteConfirmId(null);
  }

  async function handleConfirmDeleteCategory(categoryId) {
    if (categoryActionLoading) return;
    setCategoryActionLoading(true);
    setCategoryActionError("");
    setListSuccess("");
    try {
      const result = await deletePersonalCategory(categoryId);
      setCategoryDeleteConfirmId(null);
      await Promise.all([
        loadCategories(type),
        loadTransactions(monthFilter),
        loadSummary(monthFilter),
      ]);
      setListSuccess(result && result.message ? result.message : "Category deleted successfully.");
    } catch (error) {
      const handled = handleApiError(error, "Unable to delete category.");
      if (!handled.handledAuth) {
        setCategoryActionError(handled.message);
      }
    } finally {
      setCategoryActionLoading(false);
    }
  }

  const visibleCategories = useMemo(
    () => categories.filter((category) => category.type === type),
    [categories, type]
  );

  const isEditing = editingTransactionId !== null;

  // Duplicate status label colors and text
  const duplicateStatusColor = {
    new: "gray",
    duplicate: "red",
    "possible_duplicate": "orange",
    not_checked: "default",
  };

  const duplicateStatusText = {
    new: "New",
    duplicate: "Duplicate",
    "possible_duplicate": "Possible duplicate",
    not_checked: "Not checked",
  };

  // Format file size
  const formatFileSize = (bytes) => {
    if (bytes < 1024) return `${bytes} bytes`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  // Duplicate status badge
  const duplicateStatusBadge = (status) => {
    const color = duplicateStatusColor[status] || "default";
    const text = duplicateStatusText[status] || status;
    const bgClass = color === "red" ? "bg-red-100 text-red-800" : color === "orange" ? "bg-orange-100 text-orange-800" : "bg-gray-100 text-gray-800";
    return (
      <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${bgClass}`}>
        {text}
      </span>
    );
  };

  // CSV Import Preview Section
  const handleImportChange = (event) => {
    const file = event.target.files ? event.target.files[0] : null;
    if (file) {
      setImportFile(file);
      selectedFileRef.current = file;
      setImportError("");
      setImportSuccess("");
      // Reset file input so the same file can be selected again
      const dt = new DataTransfer();
      dt.items.add(file);
      event.target.files = dt.files;
    }
  };

  const handleImport = async () => {
    if (importRef.current) return;
    importRef.current = true;
    setImportLoading(true);
    setImportError("");
    setImportSuccess("");
    setPreviewData(null);
    setPreviewTruncated(false);
    setConfirmError("");
    setConfirmResult(null);

    // Use the ref to avoid stale React state
    const file = selectedFileRef.current;
    if (!file) {
      setImportError("Please select a CSV or PDF file to import.");
      importRef.current = false;
      setImportLoading(false);
      return;
    }

    // File type validation - accept CSV and PDF
    const allowedTypes = [
      "text/csv",
      "application/csv",
      "text/plain",
      "application/pdf",
    ];
    const fileExt = file.name ? file.name.substring(file.name.lastIndexOf(".")) : "";
    const fileMime = file.type ? file.type : "";
    const isValidType = allowedTypes.includes(fileMime);
    const isValidExt = [".csv", ".pdf"].includes(fileExt.toLowerCase());

    if (!isValidType || !isValidExt) {
      setImportError("Only .csv and .pdf files are accepted.");
      importRef.current = false;
      setImportLoading(false);
      return;
    }

    // File size validation (5 MB limit)
    const maxSize = 5 * 1024 * 1024; // 5 MB
    if (file.size > maxSize) {
      setImportError(`File size exceeds the 5 MB limit. Your file is ${formatFileSize(file.size)}.`);
      importRef.current = false;
      setImportLoading(false);
      return;
    }

    const formData = new FormData();
    formData.append("file", file);

    try {
      const token = getToken();
      if (!token) {
        handleAuthFailure();
        return;
      }

      const response = await fetch(`${API_BASE_URL}/personal/import/preview`, {
        method: "POST",
        body: formData,
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      // Check response status before parsing JSON to avoid crashes on
      // empty or non-JSON error bodies.
      if (!response.ok) {
        let errorMessage = `Request failed with status ${response.status}`;
        try {
          const errorData = await response.json();
          errorMessage =
            errorData && errorData.message
              ? errorData.message
              : errorMessage;
        } catch {
          // Ignore JSON parse errors for non-JSON error responses;
          // fall back to the status-based message above.
        }
        throw new Error(errorMessage);
      }

      const data = await response.json();

      // Process preview data
      const { totalRows, validRows, invalidRows, truncated, format, transactions, errors, parseErrors, parseWarnings } = data.data;

      setPreviewData({
        totalRows,
        validRows,
        invalidRows,
        truncated,
        fileType: format,
        warnings: parseWarnings || [],
        parseErrors: parseErrors || [],
        invalidErrors: Array.isArray(errors) ? errors : [],
        transactions: (transactions || []).map((tx) => ({
          ...tx,
          duplicateStatus: tx.duplicateStatus || "not_checked",
        })),
      });
      setPreviewTruncated(truncated);
      setImportSuccess("Preview generated successfully.");
    } catch (error) {
      console.error("Import error:", error);
      setImportError(error.message || "Unable to generate preview. Please try again.");
    } finally {
      importRef.current = false;
      setImportLoading(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!previewData || confirmLoading || importRef.current) return;
    setConfirmLoading(true);
    setConfirmError("");
    setConfirmResult(null);
    try {
      const payload = previewData.transactions.map((tx) => ({
        date: tx.date,
        description: tx.description,
        amountPaise: tx.amountPaise,
        type: tx.type,
        bankReference: tx.bankReference,
      }));
      const result = await confirmPersonalImport(payload);
      setConfirmResult(result && result.data ? result.data : null);
      await Promise.all([
        loadTransactions(monthFilter),
        loadSummary(monthFilter),
        loadCategories(type),
      ]);
    } catch (error) {
      const handled = handleApiError(error, "Unable to import transactions.");
      if (!handled.handledAuth) {
        setConfirmError(handled.message);
      }
    } finally {
      setConfirmLoading(false);
    }
  };

  return (
    <div className="page personal-finance-page">
      <section className="page-heading">
        <h2>Personal Finance</h2>
        <p className="content-subtitle">
          Track your own income and expenses privately. Group expenses stay separate.
        </p>
      </section>

      <Card
        title="Monthly summary"
        source={monthFilter || "Select a month"}
        className="personal-finance-card"
      >
        {summaryLoading && <p className="panel-message">Loading monthly summary...</p>}
        {!summaryLoading && summaryError && (
          <div>
            <p className="message-error">{summaryError}</p>
            <button
              type="button"
              className="secondary-button"
              onClick={() => loadSummary(monthFilter)}
            >
              Try again
            </button>
          </div>
        )}
        {!summaryLoading && !summaryError && !monthFilter && (
          <p className="panel-note">Select a month to view the monthly summary.</p>
        )}
        {!summaryLoading && !summaryError && monthFilter && !summary && (
          <p className="panel-note">Monthly summary is not available.</p>
        )}
        {!summaryLoading && !summaryError && monthFilter && summary && (
          <>
            <section className="summary-grid personal-finance-summary-grid" aria-label="Monthly summary">
              <article className="stat-card">
                <p className="stat-label">Total Income</p>
                <p className="stat-value pf-amount-income">{formatAmount(summary.totalIncomePaise)}</p>
              </article>
              <article className="stat-card">
                <p className="stat-label">Total Expenses</p>
                <p className="stat-value pf-amount-expense">{formatAmount(summary.totalExpensePaise)}</p>
              </article>
              <article className="stat-card">
                <p className="stat-label">Balance</p>
                <p className={`stat-value ${Number(summary.balancePaise) < 0 ? "pf-amount-expense" : "pf-amount-income"}`}>
                  {formatSignedAmount(summary.balancePaise)}
                </p>
              </article>
            </section>
            {Number(summary.transactionCount) === 0 ? (
              <EmptyState message="No transactions recorded for this month." />
            ) : (
              <p className="panel-note">
                {summary.transactionCount} transaction(s) in {summary.month}.
              </p>
            )}
          </>
        )}
      </Card>

      <Card
        title="Import Bank Statement"
        source="CSV or PDF upload"
        className="personal-finance-card"
      >
        <p className="panel-note">
          Upload a CSV or PDF bank statement to preview transactions. This is
          preview only – no transactions will be saved.
        </p>
        <div>
          <input
            type="file"
            ref={fileInputRef}
            accept=".csv,.pdf"
            onChange={handleImportChange}
            disabled={importLoading}
            style={{ display: "none" }}
          />
          <label
            className="secondary-button"
            onClick={() => {
              if (fileInputRef.current) {
                fileInputRef.current.click();
              }
            }}
            disabled={importLoading}
          >
            {importLoading ? "Selecting..." : "Browse file"}
          </label>
          {importFile && (
            <span className="panel-note" style={{ marginLeft: 10 }}>
              Selected: {importFile.name}
            </span>
          )}
        </div>
        <button
          type="button"
          className="secondary-button"
          onClick={handleImport}
          disabled={importLoading || !importFile}
        >
          {importLoading ? "Previewing..." : "Preview statement"}
        </button>
        {!importFile && (
          <p className="panel-note">
            No file selected. Please select a .csv or .pdf bank statement file
            (max 5 MB).
          </p>
        )}
        {importError && <p className="message-error">{importError}</p>}
        {importSuccess && <p className="message-success">{importSuccess}</p>}
        {importLoading && <p className="panel-message">Importing...</p>}
      </Card>

      {previewData && (
        <Card
          title="Import Preview"
          source={previewData.fileType || "file"}
          className="personal-finance-card"
        >
          <div className="panel-note">
            <strong>Total rows:</strong> {previewData.totalRows}
            <br />
            <strong>Valid rows:</strong> {previewData.validRows}
            <br />
            <strong>Invalid rows:</strong> {previewData.invalidRows}
            {previewTruncated && (
              <span className="panel-note">
                (Showing first 1,000 rows due to preview limit)
              </span>
            )}
            {previewData.warnings && previewData.warnings.length > 0 && (
              <div className="message-warning">
                <strong>Parser warnings:</strong>
                <ul>
                  {previewData.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="expenses-table-wrap">
            <table className="expenses-table personal-finance-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Description</th>
                  <th>Amount</th>
                  <th>Type</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {previewData.transactions.map((tx) => (
                  <tr key={tx.rowNumber}>
                    <td>{tx.date}</td>
                    <td>{tx.description || "-"}</td>
                    <td className={tx.type === "income" ? "pf-amount-income" : "pf-amount-expense"}>
                      {tx.type === "income" ? "+" : "-"}
                      {formatAmount(tx.amountPaise)}
                    </td>
                    <td>{tx.type}</td>
                    <td>{duplicateStatusBadge(tx.duplicateStatus)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {previewData.parseErrors?.length > 0 && (
            <div className="message-error">
              <strong>Parser errors:</strong>
              <ul>
                {previewData.parseErrors.map((err, index) => (
                  <li key={`parse-${index}`}>{String(err)}</li>
                ))}
              </ul>
            </div>
          )}

          {previewData.parseWarnings?.length > 0 && (
            <div className="message-warning">
              <strong>Parser warnings:</strong>
              <ul>
                {previewData.parseWarnings.map((w, index) => (
                  <li key={`parse-warn-${index}`}>{String(w)}</li>
                ))}
              </ul>
              {previewData.parseWarnings.some((w) =>
                String(w).includes("NO_USABLE_TEXT")
              ) && (
                <p className="panel-note">
                  This PDF appears to be a scanned image with no extractable text.
                  Please use OCR (Optical Character Recognition) software to convert
                  it to a text-based PDF, or upload a CSV file instead.
                </p>
              )}
            </div>
          )}

          {previewData.invalidErrors?.length > 0 && (
            <div className="message-error">
              <strong>{previewData.invalidRows} row(s) had validation errors:</strong>
              <ul>
                {previewData.invalidErrors.map((err, index) => (
                  <li key={`invalid-${err.rowNumber}-${index}`}>
                    Row {err.rowNumber}: {Array.isArray(err.errors) ? err.errors.join(", ") : String(err.errors)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="panel-note">
            <strong>Important:</strong> This preview does not save transactions. Review the details above, then confirm to save the valid rows to your records.
          </p>

          {previewData.transactions.length > 0 && (
            <div className="personal-finance-form-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={handleConfirmImport}
                disabled={confirmLoading || importLoading}
              >
                {confirmLoading ? "Importing..." : "Confirm Import"}
              </button>
            </div>
          )}

          {confirmError && <p className="message-error">{confirmError}</p>}
          {confirmResult && (
            <p className="message-success">
              Imported {confirmResult.imported} transaction(s), skipped {confirmResult.skipped}, duplicates {confirmResult.duplicates}.
            </p>
          )}
        </Card>
      )}

      <Card
        title={`Manage ${type} categories`}
        source="Your personal records"
        className="personal-finance-card"
      >
        <div className="personal-finance-inline-category">
          <label className="form-field">
            <span>New {type} category</span>
            <input
              type="text"
              value={newCategoryName}
              onChange={(event) => setNewCategoryName(event.target.value)}
              maxLength={50}
              placeholder={type === "income" ? "e.g. Salary" : "e.g. Groceries"}
              disabled={addingCategory}
            />
          </label>
          <button
            type="button"
            className="secondary-button"
            onClick={handleAddCategory}
            disabled={addingCategory || !normalizeText(newCategoryName)}
          >
            {addingCategory ? "Adding..." : "Add category"}
          </button>
        </div>

        {listSuccess && <p className="message-success">{listSuccess}</p>}
        {categoryActionError && <p className="message-error">{categoryActionError}</p>}
        {categoriesLoading && <p className="panel-message">Loading categories...</p>}
        {!categoriesLoading && categoriesError && (
          <div>
            <p className="message-error">{categoriesError}</p>
            <button
              type="button"
              className="secondary-button"
              onClick={() => loadCategories(type)}
            >
              Try again
            </button>
          </div>
        )}
        {!categoriesLoading && !categoriesError && visibleCategories.length === 0 && (
          <EmptyState message={`No ${type} categories yet.`} />
        )}
        {!categoriesLoading && visibleCategories.length > 0 && (
          <>
            <ul className="personal-finance-category-list">
              {visibleCategories.map((category) => (
                <li key={category.id} className="personal-finance-category-item">
                  {editingCategoryId === category.id ? (
                    <div className="personal-finance-category-edit">
                      <label className="form-field">
                        <span>Rename category</span>
                        <input
                          type="text"
                          value={editingCategoryName}
                          onChange={(event) => setEditingCategoryName(event.target.value)}
                          maxLength={50}
                          disabled={categoryActionLoading}
                        />
                      </label>
                      <div className="pf-row-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => handleSaveCategory(category.id)}
                          disabled={categoryActionLoading}
                        >
                          {categoryActionLoading ? "Saving..." : "Save"}
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={handleCancelEditCategory}
                          disabled={categoryActionLoading}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <span className="personal-finance-category-name">{category.name}</span>
                      <div className="pf-row-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => handleStartEditCategory(category)}
                          disabled={categoryActionLoading || deletingTransactionId !== null}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="danger-button"
                          onClick={() => handleRequestDeleteCategory(category.id)}
                          disabled={categoryActionLoading || deletingTransactionId !== null}
                        >
                          Delete
                        </button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>

            {categoryDeleteConfirmId !== null && (
              <div className="expense-delete-confirm">
                <p className="expense-delete-warning">
                  Are you sure you want to delete this category? Your transactions will not be
                  deleted; any linked to this category will become Uncategorized.
                </p>
                {categoryActionError && <p className="message-error">{categoryActionError}</p>}
                <div className="personal-finance-form-actions">
                  <button
                    type="button"
                    className="danger-button"
                    onClick={() => handleConfirmDeleteCategory(categoryDeleteConfirmId)}
                    disabled={categoryActionLoading}
                  >
                    {categoryActionLoading ? "Deleting..." : "Confirm Delete"}
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={handleCancelDeleteCategory}
                    disabled={categoryActionLoading}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <Card
        title={isEditing ? "Edit transaction" : "Add transaction"}
        source="Manual entry"
        className="personal-finance-card"
      >
        <form className="personal-finance-form" onSubmit={handleSubmit}>
          <div className="personal-finance-type-toggle" role="group" aria-label="Transaction type">
            {["expense", "income"].map((option) => (
              <label
                key={option}
                className={`type-option ${type === option ? "selected" : ""}`}
              >
                <input
                  type="radio"
                  name="transactionType"
                  value={option}
                  checked={type === option}
                  onChange={() => handleTypeChange(option)}
                  disabled={submitting || editLoading}
                />
                <span>{option === "income" ? "Income" : "Expense"}</span>
              </label>
            ))}
          </div>

          <div className="personal-finance-form-grid">
            <label className="form-field">
              <span>Amount (₹)</span>
              <input
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0.00"
                disabled={submitting || editLoading}
              />
            </label>
            <label className="form-field">
              <span>Date</span>
              <input
                type="date"
                value={transactionDate}
                onChange={(event) => setTransactionDate(event.target.value)}
                disabled={submitting || editLoading}
              />
            </label>
            <label className="form-field">
              <span>Category</span>
              <select
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
                disabled={submitting || editLoading || categoriesLoading}
              >
                <option value="">Uncategorized</option>
                {visibleCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Payment method</span>
              <select
                value={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value)}
                disabled={submitting || editLoading}
              >
                {PAYMENT_METHODS.map((method) => (
                  <option key={method.value} value={method.value}>
                    {method.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field form-field-full">
              <span>Description</span>
              <input
                type="text"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={255}
                placeholder="Optional description"
                disabled={submitting || editLoading}
              />
            </label>
            <label className="form-field form-field-full">
              <span>Note</span>
              <input
                type="text"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={255}
                placeholder="Optional note"
                disabled={submitting || editLoading}
              />
            </label>
          </div>

          {formError && <p className="message-error">{formError}</p>}
          {formSuccess && <p className="message-success">{formSuccess}</p>}
          {editError && <p className="message-error">{editError}</p>}

          <div className="personal-finance-form-actions">
            <button type="submit" disabled={submitting || editLoading}>
              {submitting ? "Saving..." : isEditing ? "Update transaction" : "Add transaction"}
            </button>
            {isEditing && (
              <button
                type="button"
                className="secondary-button"
                onClick={handleCancelEdit}
                disabled={submitting}
              >
                Cancel edit
              </button>
            )}
          </div>
        </form>
      </Card>

      <Card title="Transactions" source="Your personal records" className="personal-finance-card">
        <div className="personal-finance-list-toolbar">
          <label className="form-field personal-finance-month-filter">
            <span>Month</span>
            <input
              type="month"
              value={monthFilter}
              onChange={(event) => setMonthFilter(event.target.value)}
              disabled={transactionsLoading}
            />
          </label>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              loadTransactions(monthFilter);
              loadSummary(monthFilter);
            }}
            disabled={transactionsLoading}
          >
            {transactionsLoading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {listSuccess && <p className="message-success">{listSuccess}</p>}

        {deleteConfirmId !== null && (
          <div className="expense-delete-confirm">
            <p className="expense-delete-warning">
              Are you sure you want to delete this transaction? This action cannot be undone.
            </p>
            {deleteError && <p className="message-error">{deleteError}</p>}
            <div className="personal-finance-form-actions">
              <button
                type="button"
                className="danger-button"
                onClick={() => handleConfirmDeleteTransaction(deleteConfirmId)}
                disabled={deletingTransactionId !== null}
              >
                {deletingTransactionId !== null ? "Deleting..." : "Confirm Delete"}
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={handleCancelDeleteTransaction}
                disabled={deletingTransactionId !== null}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {transactionsLoading && <p className="panel-message">Loading transactions...</p>}
        {!transactionsLoading && transactionsError && (
          <div>
            <p className="message-error">{transactionsError}</p>
            <button type="button" className="secondary-button" onClick={() => loadTransactions(monthFilter)}>
              Try again
            </button>
          </div>
        )}
        {!transactionsLoading && !transactionsError && transactions.length === 0 && (
          <EmptyState message="No transactions found for this month." />
        )}
        {!transactionsLoading && !transactionsError && transactions.length > 0 && (
          <div className="expenses-table-wrap">
            <table className="expenses-table personal-finance-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Category</th>
                  <th>Description</th>
                  <th>Payment</th>
                  <th>Amount</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td>{formatDate(tx.transactionDate)}</td>
                    <td>
                      <span className={`pf-type-badge ${tx.type === "income" ? "income" : "expense"}`}>
                        {tx.type === "income" ? "Income" : "Expense"}
                      </span>
                    </td>
                    <td>{tx.categoryName || "Uncategorized"}</td>
                    <td>{tx.description || tx.note || "-"}</td>
                    <td>{formatPaymentMethod(tx.paymentMethod)}</td>
                    <td className={tx.type === "income" ? "pf-amount-income" : "pf-amount-expense"}>
                      {tx.type === "income" ? "+" : "-"}
                      {formatAmount(tx.amountPaise)}
                    </td>
                    <td>
                      <div className="pf-row-actions">
                        <button
                          type="button"
                          className="secondary-button pf-edit-button"
                          onClick={() => handleEditClick(tx.id)}
                          disabled={submitting || editLoading || deletingTransactionId !== null}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="danger-button pf-delete-button"
                          onClick={() => handleRequestDeleteTransaction(tx.id)}
                          disabled={submitting || editLoading || deletingTransactionId !== null}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default PersonalFinancePage;
