import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { StatCard } from "@/components/common/StatCard";
import { ApiError } from "@/components/errors/ApiError";
import LoginPage from "@/pages/auth/LoginPage";
import WalletPage from "@/pages/member/WalletPage";
import { Wallet } from "lucide-react";

const mockUseWallet = vi.fn();
const mockUseWalletTransactions = vi.fn();
const mockUseWithdraw = vi.fn();

vi.mock("@/hooks/queries/useMember", () => ({
  useWallet: () => mockUseWallet(),
  useWalletTransactions: () => mockUseWalletTransactions(),
  useWithdraw: () => mockUseWithdraw(),
}));

describe("UI Components & Pages", () => {
  beforeEach(() => {
    mockUseWallet.mockReset();
    mockUseWalletTransactions.mockReset();
    mockUseWithdraw.mockReset();
  });

  it("renders StatCard label and value", () => {
    render(<StatCard label="EcoPoints" value="1,250" icon={Wallet} />);
    expect(screen.getByText("EcoPoints")).toBeInTheDocument();
    expect(screen.getByText("1,250")).toBeInTheDocument();
  });

  it("renders ApiError and invokes retry callback", () => {
    const onRetry = vi.fn();
    render(<ApiError onRetry={onRetry} />);
    const btn = screen.getByRole("button", { name: /retry|try again/i });
    fireEvent.click(btn);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders LoginPage email and password inputs", () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
  });

  it("renders WalletPage loading state", () => {
    mockUseWallet.mockReturnValue({ isLoading: true, isError: false });
    mockUseWalletTransactions.mockReturnValue({ isLoading: true, isError: false });
    mockUseWithdraw.mockReturnValue({ mutate: vi.fn(), isPending: false });

    const { container } = render(<WalletPage />);
    expect(container.firstChild).not.toBeNull();
  });

  it("renders WalletPage error state and retries", () => {
    const refetch = vi.fn();
    mockUseWallet.mockReturnValue({ isLoading: false, isError: true, refetch, isFetching: false });
    mockUseWalletTransactions.mockReturnValue({ isLoading: false, isError: false, data: { data: [] } });
    mockUseWithdraw.mockReturnValue({ mutate: vi.fn(), isPending: false });

    render(<WalletPage />);
    fireEvent.click(screen.getByRole("button", { name: /retry|try again/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("renders WalletPage balances and submits withdrawal", () => {
    const mutate = vi.fn();
    mockUseWallet.mockReturnValue({
      isLoading: false,
      isError: false,
      data: { data: { availableBalance: 400, cashbackBalance: 50, ecoPointsBalance: 120 } },
    });
    mockUseWalletTransactions.mockReturnValue({
      isLoading: false,
      isError: false,
      data: { data: [] },
    });
    mockUseWithdraw.mockReturnValue({ mutate, isPending: false });

    render(<WalletPage />);
    expect(screen.getByText("₹400")).toBeInTheDocument();
    expect(screen.getByText("₹50")).toBeInTheDocument();
    expect(screen.getByText("120")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: /withdraw/i }));
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 150, method: "upi" })
    );
  });
});

