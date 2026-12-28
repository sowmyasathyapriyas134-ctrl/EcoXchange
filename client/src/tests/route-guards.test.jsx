import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { PrivateRoute } from "@/routes/PrivateRoute";
import { RoleRoute } from "@/routes/RoleRoute";
import { AdminProtectedRoute } from "@/routes/AdminProtectedRoute";
import { useAuthStore } from "@/store/auth.store";

function renderWithRouter(ui, initialEntries = ["/protected"]) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </HelmetProvider>
  );
}

describe("Route Guards", () => {
  beforeEach(() => {
    useAuthStore.getState().logout();
  });

  it("PrivateRoute redirects unauthenticated users to /login", () => {
    renderWithRouter(
      <Routes>
        <Route path="/login" element={<div>Login Page</div>} />
        <Route element={<PrivateRoute />}>
          <Route path="/protected" element={<div>Secret Content</div>} />
        </Route>
      </Routes>
    );
    expect(screen.getByText("Login Page")).toBeInTheDocument();
  });

  it("PrivateRoute renders child route when authenticated", () => {
    useAuthStore.getState().setSession({
      token: "t",
      user: { id: "1", role: "citizen", membershipStatus: "member" },
      modelName: "User",
    });
    renderWithRouter(
      <Routes>
        <Route element={<PrivateRoute />}>
          <Route path="/protected" element={<div>Secret Content</div>} />
        </Route>
      </Routes>
    );
    expect(screen.getByText("Secret Content")).toBeInTheDocument();
  });

  it("RoleRoute redirects unauthorized roles to /forbidden", () => {
    useAuthStore.getState().setSession({
      token: "t",
      user: { id: "1", role: "citizen", membershipStatus: "trial" },
      modelName: "User",
    });
    renderWithRouter(
      <Routes>
        <Route path="/forbidden" element={<div>Forbidden Page</div>} />
        <Route element={<RoleRoute allowedRoles={["supervisor"]} />}>
          <Route path="/protected" element={<div>Supervisor Area</div>} />
        </Route>
      </Routes>
    );
    expect(screen.getByText("Forbidden Page")).toBeInTheDocument();
  });

  it("RoleRoute allows authorized role", () => {
    useAuthStore.getState().setSession({
      token: "t",
      user: { id: "1", role: "supervisor" },
      modelName: "Supervisor",
    });
    renderWithRouter(
      <Routes>
        <Route element={<RoleRoute allowedRoles={["supervisor"]} />}>
          <Route path="/protected" element={<div>Supervisor Area</div>} />
        </Route>
      </Routes>
    );
    expect(screen.getByText("Supervisor Area")).toBeInTheDocument();
  });

  it("AdminProtectedRoute redirects unauthenticated user to /admin-sowmya", () => {
    renderWithRouter(
      <Routes>
        <Route path="/admin-sowmya" element={<div>Admin Login</div>} />
        <Route element={<AdminProtectedRoute />}>
          <Route path="/protected" element={<div>Admin Panel</div>} />
        </Route>
      </Routes>
    );
    expect(screen.getByText("Admin Login")).toBeInTheDocument();
  });

  it("AdminProtectedRoute hides admin panel (404) from non-admin users", () => {
    useAuthStore.getState().setSession({
      token: "t",
      user: { id: "1", role: "citizen", membershipStatus: "member" },
      modelName: "User",
    });
    renderWithRouter(
      <Routes>
        <Route element={<AdminProtectedRoute />}>
          <Route path="/protected" element={<div>Admin Panel</div>} />
        </Route>
      </Routes>
    );
    expect(screen.queryByText("Admin Panel")).not.toBeInTheDocument();
  });

  it("AdminProtectedRoute renders panel for admin users", () => {
    useAuthStore.getState().setSession({
      token: "t",
      user: { id: "1", role: "admin" },
      modelName: "Admin",
    });
    renderWithRouter(
      <Routes>
        <Route element={<AdminProtectedRoute />}>
          <Route path="/protected" element={<div>Admin Panel</div>} />
        </Route>
      </Routes>
    );
    expect(screen.getByText("Admin Panel")).toBeInTheDocument();
  });
});

