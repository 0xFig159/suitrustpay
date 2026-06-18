import type { TokenSymbol } from "@suitrustpay/shared";
import { create } from "zustand";

interface CheckoutState {
  selectedToken: TokenSymbol;
  slippageBps: number;
  setSelectedToken: (token: TokenSymbol) => void;
  setSlippageBps: (slippageBps: number) => void;
}

export const useCheckoutStore = create<CheckoutState>((set) => ({
  selectedToken: "USDC",
  slippageBps: 50,
  setSelectedToken: (selectedToken) => set({ selectedToken }),
  setSlippageBps: (slippageBps) => set({ slippageBps }),
}));
