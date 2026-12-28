import { describe, it, expect, beforeEach } from "vitest";
import {
  resolveAppRole,
  roleAllowed,
  homePathForUser,
  normalizePhone,
} from "@/utils/role";
import { useAuthStore } from "@/store/auth.store";

describe("Role & Auth Store Utilities", () => {
  beforeEach(() => {
    useAuthStore.getState().logout();
  });

  it("resolves citizen membership status to trial_member or member", () => {
    expect(resolveAppRole({ role: "citizen", membershipStatus: "trial" })).toBe("trial_member");
    expect(resolveAppRole({ role: "citizen", membershipStatus: "member" })).toBe("member");
    expect(resolveAppRole({ role: "delivery" })).toBe("delivery_agent");
    expect(resolveAppRole({ role: "supervisor" })).toBe("supervisor");
    expect(resolveAppRole({ role: "admin" })).toBe("admin");
    expect(resolveAppRole(null)).toBeNull();
  });

  it("checks roleAllowed correctly across allowed role arrays", () => {
    const member = { role: "citizen", membershipStatus: "member" };
    const trial = { role: "citizen", membershipStatus: "trial" };
    expect(roleAllowed(member, ["member"])).toBe(true);
    expect(roleAllowed(trial, ["member"])).toBe(false);
    expect(roleAllowed(trial, ["trial_member", "member"])).toBe(true);
  });

  it("computes homePathForUser for every role", () => {
    expect(homePathForUser({ role: "citizen", membershipStatus: "trial" })).toBe("/trial/dashboard");
    expect(homePathForUser({ role: "citizen", membershipStatus: "member" })).toBe("/member/dashboard");
    expect(homePathForUser({ role: "supervisor" })).toBe("/supervisor/dashboard");
    expect(homePathForUser({ role: "delivery_agent" })).toBe("/delivery/dashboard");
    expect(homePathForUser({ role: "recycler" })).toBe("/recycler/dashboard");
    expect(homePathForUser({ role: "admin" })).toBe("/admin-sowmya/dashboard");
    expect(homePathForUser(null)).toBe("/login");
  });

  it("normalizes Indian 10-digit and E.164 phone numbers", () => {
    expect(normalizePhone("9876543210")).toBe("+919876543210");
    expect(normalizePhone("+91 98765 43210")).toBe("+919876543210");
    expect(normalizePhone("")).toBe("");
  });

  it("manages auth session state in Zustand store", () => {
    const store = useAuthStore.getState();
    expect(store.isAuthenticated).toBe(false);

    store.setSession({
      token: "jwt_123",
      user: { id: "u1", role: "citizen", membershipStatus: "member" },
      modelName: "User",
    });

    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().token).toBe("jwt_123");

    useAuthStore.getState().logout();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().token).toBeNull();
  });
});

