import { contextBridge, ipcRenderer } from 'electron';

export type DesktopStatus = {
  databaseReady: boolean;
  databasePath: string;
  deviceUuid: string;
  pullCursor: string | null;
  lastSyncAt: string | null;
  syncError: string | null;
  outboxError: string | null;
  pendingCount: number;
  conflictCount: number;
  role: 'owner' | 'cashier' | null;
  configured: boolean;
  connected: boolean;
  online: boolean;
};

export interface DesktopSyncApi {
  getStatus(): Promise<DesktopStatus>;
  loginAndPair(payload: unknown): Promise<{
    connected: boolean;
    syncedAt: string;
  }>;
  forgetCredentials(): Promise<{ forgotten: true }>;
  syncNow(): Promise<{ connected: boolean; syncedAt: string }>;
}

contextBridge.exposeInMainWorld('pharmacyDesktop', {
  getStatus: (): Promise<DesktopStatus> =>
    ipcRenderer.invoke('desktop:get-status'),
  loginAndPair: (payload: unknown) =>
    ipcRenderer.invoke('desktop:login-and-pair', payload),
  forgetCredentials: () =>
    ipcRenderer.invoke('desktop:forget-device-credentials'),
  syncNow: () => ipcRenderer.invoke('desktop:sync-now'),
  search: (query: string) => ipcRenderer.invoke('desktop:search', query),
  listFavourites: () => ipcRenderer.invoke('desktop:list-favourites'),
  listBanks: () => ipcRenderer.invoke('desktop:list-banks'),
  listCustomerDueSales: (customerId: string) =>
    ipcRenderer.invoke('desktop:list-customer-due-sales', customerId),
  searchCustomers: (query: string) =>
    ipcRenderer.invoke('desktop:search-customers', query),
  collectDue: (payload: unknown) =>
    ipcRenderer.invoke('desktop:collect-due', payload),
  createMedicine: (payload: unknown) =>
    ipcRenderer.invoke('desktop:create-medicine', payload),
  listSuppliers: () => ipcRenderer.invoke('desktop:list-suppliers'),
  createSupplier: (payload: unknown) =>
    ipcRenderer.invoke('desktop:create-supplier', payload),
  deactivateSupplier: (payload: unknown) =>
    ipcRenderer.invoke('desktop:deactivate-supplier', payload),
  saveHeld: (basket: unknown) =>
    ipcRenderer.invoke('desktop:save-held', basket),
  listHeld: () => ipcRenderer.invoke('desktop:list-held'),
  deleteHeld: (heldId: string) =>
    ipcRenderer.invoke('desktop:delete-held', heldId),
  checkout: (payload: unknown) =>
    ipcRenderer.invoke('desktop:checkout', payload),
  returnSale: (payload: unknown) =>
    ipcRenderer.invoke('desktop:return-sale', payload),
  voidSale: (payload: unknown) =>
    ipcRenderer.invoke('desktop:void-sale', payload),
  listSales: () => ipcRenderer.invoke('desktop:list-sales'),
  getSale: (saleId: string) => ipcRenderer.invoke('desktop:get-sale', saleId),
  receiveStock: (payload: unknown) =>
    ipcRenderer.invoke('desktop:receive-stock', payload),
});
