import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "./api";
import type {
  AllocationRules,
  Category,
  Currency,
  Dashboard,
  EmergencyFund,
  ExpenseDetail,
  Goal,
  IncomeDetail,
  IncomeEntry,
  Profile,
} from "./types";

/** null means signed in but no profile yet (the API answers 409 profile_required). */
export function useProfile(enabled = true) {
  return useQuery({
    queryKey: ["me"],
    enabled,
    queryFn: async () => {
      try {
        return await api<Profile>("/me");
      } catch (e) {
        if (e instanceof ApiError && e.code === "profile_required") return null;
        throw e;
      }
    },
  });
}

export const useDashboard = () => useQuery({ queryKey: ["dashboard"], queryFn: () => api<Dashboard>("/dashboard") });
export const useGoals = () => useQuery({ queryKey: ["goals"], queryFn: () => api<Goal[]>("/goals") });
export const useCategories = () => useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/categories") });
export const useEmergencyFunds = () =>
  useQuery({ queryKey: ["emergency-fund"], queryFn: () => api<EmergencyFund[]>("/emergency-fund") });
export const useAllocationRules = () =>
  useQuery({ queryKey: ["allocation-rules"], queryFn: () => api<AllocationRules>("/allocation-rules") });

/** One row of GET /activity: everything that moved money. */
type ActivityBase = { id: string; date: string; currency: Currency; amount: string };
export type ActivityItem =
  | (ActivityBase & { kind: "income"; sourceType: IncomeEntry["sourceType"]; note: string | null })
  | (ActivityBase & { kind: "expense"; categoryName: string; note: string | null })
  | (ActivityBase & { kind: "goal_withdrawal"; goalId: string; goalName: string; reason: string })
  | (ActivityBase & { kind: "goal_add"; goalId: string; goalName: string })
  | (ActivityBase & { kind: "fund_withdrawal"; reason: string })
  | (ActivityBase & { kind: "fund_add" })
  | (ActivityBase & { kind: "conversion"; fromCurrency: Currency; fromAmount: string; toCurrency: Currency; toAmount: string; zigPerUsd: string });

export const useIncome = (id: string) =>
  useQuery({ queryKey: ["income", id], queryFn: () => api<IncomeDetail>(`/income/${id}`) });
export const useExpense = (id: string) =>
  useQuery({ queryKey: ["expense", id], queryFn: () => api<ExpenseDetail>(`/expenses/${id}`) });

/** The most recent currency conversion, whose rate pre-fills the next one (null if none yet). */
export const useLastConversion = () =>
  useQuery({
    queryKey: ["last-conversion"],
    queryFn: async () => (await api<{ zigPerUsd: string }[]>("/wallets/conversions?limit=1"))[0] ?? null,
  });

/** The most recent salary, for "Log salary again" (null if none logged yet). */
export const useLastSalary = () =>
  useQuery({
    queryKey: ["last-salary"],
    queryFn: async () => (await api<IncomeEntry[]>("/income?sourceType=salary&limit=1"))[0] ?? null,
  });

/** Everything that moved money since `from`, newest first (the API sorts it). */
export function useActivity(from: string) {
  return useQuery({
    queryKey: ["activity", from],
    queryFn: () => api<ActivityItem[]>(`/activity?from=${from}`),
  });
}

/**
 * A write that refreshes everything afterwards. One income touches wallets, goals,
 * the fund and the dashboard, so refetching all queries is simpler than tracking which.
 */
export function useApiMutation<TBody, TResult>(request: (body: TBody) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
