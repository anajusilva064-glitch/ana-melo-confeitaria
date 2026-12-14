'use client';

import React, { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { Order } from '@/types';
import {
  CustomerAccountProfile,
  CustomerAuthResult,
  CustomerSavedEvent,
  customerSupabase,
  deleteMyCustomerAccountData,
  fetchMyCustomerOrders,
  getCurrentCustomerAccount,
  loginCustomerAccount,
  logoutCustomerAccount,
  sendCustomerPasswordReset,
  signUpCustomerAccount,
  updateCustomerAccountProfile,
} from '@/lib/customer-auth';

export type CustomerModalTab = 'login' | 'register' | 'orders' | 'dates' | 'profile';

export type RememberedGuestInfo = {
  name: string;
  phone: string;
  email: string;
};

const GUEST_STORAGE_KEY = 'ana_melo_last_customer_v1';

type CustomerAuthContextType = {
  customerAccount: CustomerAccountProfile | null;
  isCustomerLoading: boolean;
  myOrders: Order[];
  isLoadingOrders: boolean;
  rememberedGuest: RememberedGuestInfo;
  saveRememberedGuest: (info: Partial<RememberedGuestInfo>) => void;

  // Modal de Conta / Meus Pedidos
  isAccountModalOpen: boolean;
  setIsAccountModalOpen: (open: boolean) => void;
  accountModalTab: CustomerModalTab;
  setAccountModalTab: (tab: CustomerModalTab) => void;
  openAccountModal: (tab?: CustomerModalTab) => void;

  // Ações
  login: (email: string, password: string) => Promise<CustomerAuthResult>;
  register: (params: {
    fullName: string;
    phone: string;
    email: string;
    password: string;
    marketingOptIn?: boolean;
    initialEvent?: Omit<CustomerSavedEvent, 'id'>;
  }) => Promise<CustomerAuthResult>;
  logout: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<{ success: boolean; message: string }>;
  updateProfile: (updates: {
    fullName?: string;
    phone?: string;
    marketingOptIn?: boolean;
  }) => Promise<CustomerAuthResult>;
  deleteAccountData: () => Promise<{ success: boolean; message: string }>;
  addSavedDate: (event: Omit<CustomerSavedEvent, 'id'>) => Promise<CustomerAuthResult>;
  removeSavedDate: (eventId: string) => Promise<CustomerAuthResult>;
  refreshMyOrders: () => Promise<void>;
};

const CustomerAuthContext = createContext<CustomerAuthContextType | undefined>(undefined);

export function CustomerAuthProvider({ children }: { children: ReactNode }) {
  const [customerAccount, setCustomerAccount] = useState<CustomerAccountProfile | null>(null);
  const [isCustomerLoading, setIsCustomerLoading] = useState<boolean>(true);
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [isLoadingOrders, setIsLoadingOrders] = useState<boolean>(false);

  const [rememberedGuest, setRememberedGuest] = useState<RememberedGuestInfo>({
    name: '',
    phone: '',
    email: '',
  });

  const [isAccountModalOpen, setIsAccountModalOpen] = useState<boolean>(false);
  const [accountModalTab, setAccountModalTab] = useState<CustomerModalTab>('login');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(GUEST_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        setRememberedGuest({
          name: String(parsed?.name || ''),
          phone: String(parsed?.phone || ''),
          email: String(parsed?.email || ''),
        });
      }
    } catch {}
  }, []);

  const saveRememberedGuest = useCallback((info: Partial<RememberedGuestInfo>) => {
    setRememberedGuest((prev) => {
      const next = {
        name: info.name !== undefined ? info.name : prev.name,
        phone: info.phone !== undefined ? info.phone : prev.phone,
        email: info.email !== undefined ? info.email : prev.email,
      };
      try {
        localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const refreshMyOrders = useCallback(async () => {
    setIsLoadingOrders(true);
    try {
      const orders = await fetchMyCustomerOrders();
      setMyOrders(orders);
    } finally {
      setIsLoadingOrders(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      const profile = await getCurrentCustomerAccount();
      if (!active) return;
      setCustomerAccount(profile);
      setIsCustomerLoading(false);
      if (profile) {
        void refreshMyOrders();
      }
    }

    void loadInitial();

    if (!customerSupabase) return;

    const { data } = customerSupabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (!session?.user) {
        setCustomerAccount(null);
        setMyOrders([]);
      } else {
        void getCurrentCustomerAccount().then((p) => {
          if (active) {
            setCustomerAccount(p);
            if (p) void refreshMyOrders();
          }
        });
      }
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [refreshMyOrders]);

  const openAccountModal = useCallback(
    (tab?: CustomerModalTab) => {
      if (tab) {
        setAccountModalTab(tab);
      } else {
        setAccountModalTab(customerAccount ? 'orders' : 'login');
      }
      setIsAccountModalOpen(true);
    },
    [customerAccount]
  );

  const login = useCallback(
    async (email: string, password: string): Promise<CustomerAuthResult> => {
      const res = await loginCustomerAccount(email, password);
      if (res.success && res.profile) {
        setCustomerAccount(res.profile);
        saveRememberedGuest({
          name: res.profile.fullName,
          phone: res.profile.phone,
          email: res.profile.email,
        });
        void refreshMyOrders();
      }
      return res;
    },
    [refreshMyOrders, saveRememberedGuest]
  );

  const register = useCallback(
    async (params: {
      fullName: string;
      phone: string;
      email: string;
      password: string;
      marketingOptIn?: boolean;
      initialEvent?: Omit<CustomerSavedEvent, 'id'>;
    }): Promise<CustomerAuthResult> => {
      const res = await signUpCustomerAccount(params);
      saveRememberedGuest({
        name: params.fullName.trim(),
        phone: params.phone.trim(),
        email: params.email.trim(),
      });
      if (res.success && res.profile) {
        setCustomerAccount(res.profile);
        void refreshMyOrders();
      }
      return res;
    },
    [refreshMyOrders, saveRememberedGuest]
  );

  const logout = useCallback(async () => {
    await logoutCustomerAccount();
    setCustomerAccount(null);
    setMyOrders([]);
    setAccountModalTab('login');
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    return sendCustomerPasswordReset(email);
  }, []);

  const updateProfile = useCallback(
    async (updates: {
      fullName?: string;
      phone?: string;
      marketingOptIn?: boolean;
    }): Promise<CustomerAuthResult> => {
      const res = await updateCustomerAccountProfile(updates);
      if (res.success && res.profile) {
        setCustomerAccount(res.profile);
        saveRememberedGuest({
          name: res.profile.fullName,
          phone: res.profile.phone,
          email: res.profile.email,
        });
      }
      return res;
    },
    [saveRememberedGuest]
  );

  const deleteAccountData = useCallback(async () => {
    const res = await deleteMyCustomerAccountData();
    if (res.success) {
      setCustomerAccount(null);
      setMyOrders([]);
      try {
        localStorage.removeItem(GUEST_STORAGE_KEY);
      } catch {}
      setRememberedGuest({ name: '', phone: '', email: '' });
      setAccountModalTab('login');
    }
    return res;
  }, []);

  const addSavedDate = useCallback(
    async (event: Omit<CustomerSavedEvent, 'id'>): Promise<CustomerAuthResult> => {
      if (!customerAccount) {
        return { success: false, message: 'Faça login para salvar datas.' };
      }
      const nextEvents: CustomerSavedEvent[] = [
        ...customerAccount.savedEvents,
        {
          id: `csevt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          ...event,
        },
      ];
      const res = await updateCustomerAccountProfile({ savedEvents: nextEvents });
      if (res.success && res.profile) {
        setCustomerAccount(res.profile);
      }
      return res;
    },
    [customerAccount]
  );

  const removeSavedDate = useCallback(
    async (eventId: string): Promise<CustomerAuthResult> => {
      if (!customerAccount) {
        return { success: false, message: 'Faça login para editar suas datas.' };
      }
      const nextEvents = customerAccount.savedEvents.filter((e) => e.id !== eventId);
      const res = await updateCustomerAccountProfile({ savedEvents: nextEvents });
      if (res.success && res.profile) {
        setCustomerAccount(res.profile);
      }
      return res;
    },
    [customerAccount]
  );

  return (
    <CustomerAuthContext.Provider
      value={{
        customerAccount,
        isCustomerLoading,
        myOrders,
        isLoadingOrders,
        rememberedGuest,
        saveRememberedGuest,
        isAccountModalOpen,
        setIsAccountModalOpen,
        accountModalTab,
        setAccountModalTab,
        openAccountModal,
        login,
        register,
        logout,
        sendPasswordReset,
        updateProfile,
        deleteAccountData,
        addSavedDate,
        removeSavedDate,
        refreshMyOrders,
      }}
    >
      {children}
    </CustomerAuthContext.Provider>
  );
}

export function useCustomerAuth() {
  const ctx = useContext(CustomerAuthContext);
  if (!ctx) {
    throw new Error('useCustomerAuth deve ser usado dentro de CustomerAuthProvider');
  }
  return ctx;
}
