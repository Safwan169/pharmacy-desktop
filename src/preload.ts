import { contextBridge, ipcRenderer } from 'electron';

export type DesktopStatus = {
  databaseReady: boolean;
  databasePath: string;
  deviceUuid: string;
  pullCursor: string | null;
  lastSyncAt: string | null;
  pendingCount: number;
  conflictCount: number;
};

contextBridge.exposeInMainWorld('pharmacyDesktop', {
  getStatus: (): Promise<DesktopStatus> =>
    ipcRenderer.invoke('desktop:get-status'),
  search: (query: string) => ipcRenderer.invoke('desktop:search', query),
  listFavourites: () => ipcRenderer.invoke('desktop:list-favourites'),
  listBanks: () => ipcRenderer.invoke('desktop:list-banks'),
  searchCustomers: (query: string) =>
    ipcRenderer.invoke('desktop:search-customers', query),
  collectDue: (payload: unknown) =>
    ipcRenderer.invoke('desktop:collect-due', payload),
  listSuppliers: () => ipcRenderer.invoke('desktop:list-suppliers'),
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
