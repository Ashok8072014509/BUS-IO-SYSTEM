import axios from "axios";

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 45000,
  headers: {
    "Content-Type": "application/json",
  },
});

export function extractErrorMessage(error, fallback = "An unexpected error occurred.") {
  const detail = error?.response?.data?.detail;
  if (typeof detail === "string" && detail.trim()) {
    return detail;
  }
  if (Array.isArray(detail) && detail.length > 0) {
    return detail.map((item) => item.msg || JSON.stringify(item)).join("; ");
  }
  if (error?.message) {
    return error.message;
  }
  return fallback;
}

// Buses
export const getBuses = async () => {
  const { data } = await apiClient.get("/api/buses");
  return data;
};

export const createBus = async (payload) => {
  const { data } = await apiClient.post("/api/buses", payload);
  return data;
};

export const updateBus = async (busId, payload) => {
  const { data } = await apiClient.put(`/api/buses/${busId}`, payload);
  return data;
};

export const deleteBus = async (busId) => {
  await apiClient.delete(`/api/buses/${busId}`);
};

// Dashboard
export const getDashboardSummary = async (month, year) => {
  const { data } = await apiClient.get("/api/dashboard", { params: { month, year } });
  return data;
};

// Daily Income
export const getDailyIncomes = async (params = {}) => {
  const { data } = await apiClient.get("/api/daily-income", { params });
  return data;
};

export const createDailyIncome = async (payload) => {
  const { data } = await apiClient.post("/api/daily-income", payload);
  return data;
};

export const updateDailyIncome = async (id, payload) => {
  const { data } = await apiClient.put(`/api/daily-income/${id}`, payload);
  return data;
};

export const deleteDailyIncome = async (id) => {
  await apiClient.delete(`/api/daily-income/${id}`);
};

// Additional Expenses
export const getExpenseCategories = async () => {
  const { data } = await apiClient.get("/api/additional-expenses/categories");
  return data;
};

export const getAdditionalExpenses = async (params = {}) => {
  const { data } = await apiClient.get("/api/additional-expenses", { params });
  return data;
};

export const createAdditionalExpense = async (payload) => {
  const { data } = await apiClient.post("/api/additional-expenses", payload);
  return data;
};

export const updateAdditionalExpense = async (id, payload) => {
  const { data } = await apiClient.put(`/api/additional-expenses/${id}`, payload);
  return data;
};

export const deleteAdditionalExpense = async (id) => {
  await apiClient.delete(`/api/additional-expenses/${id}`);
};

// Reports
export const getMonthlyReportPreview = async (params) => {
  const { data } = await apiClient.get("/api/reports/preview", { params });
  return data;
};

export const downloadMonthlyReportPdf = async (params) => {
  const response = await apiClient.get("/api/reports/monthly-pdf", {
    params,
    responseType: "blob",
  });
  return response;
};
