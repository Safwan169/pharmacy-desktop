import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Card, CardBody, CardHeader } from './components/ui/card';
import { Badge } from './components/ui/badge';
import { Sidebar, type DesktopScreen } from './components/layout/sidebar';
import { Topbar } from './components/layout/topbar';
import { DesktopLogin } from './components/layout/desktop-login';
import { desktopApi } from './components/layout/desktop-api';
import { PageHeader } from './components/layout/page-header';
import type { DesktopStatus } from './preload';
import {
  ArrowLeft,
  Banknote,
  Download,
  Landmark,
  Loader2,
  PauseCircle,
  Printer,
  Plus,
  Minus,
  Pill,
  ReceiptText,
  Search,
  ShoppingCart,
  Smartphone,
  TrendingUp,
  Trash2,
  Undo2,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import '@fontsource-variable/geist';
import './index.css';

declare global {
  interface Window {
    pharmacyDesktop: {
      search(query: string): Promise<Medicine[]>;
      listFavourites(): Promise<Medicine[]>;
      listBanks(): Promise<Array<{ name: string }>>;
      searchCustomers(query: string): Promise<DesktopCustomer[]>;
      listCustomerDueSales(customerId: string): Promise<CustomerDueSale[]>;
      collectDue(payload: unknown): Promise<DueCollectionResult>;
      createMedicine(payload: unknown): Promise<Medicine>;
      listSuppliers(): Promise<
        Array<{ client_id: string; name: string; phone: string | null }>
      >;
      createSupplier(payload: unknown): Promise<{
        client_id: string;
        name: string;
        phone: string | null;
      }>;
      deactivateSupplier(payload: unknown): Promise<{ deactivated: true }>;
      saveHeld(basket: unknown): Promise<{ client_id: string }>;
      listHeld(): Promise<
        Array<{ client_id: string; basket_json: string; created_at: string }>
      >;
      deleteHeld(heldId: string): Promise<{ deleted: boolean }>;
      checkout(payload: unknown): Promise<CheckoutResult>;
      returnSale(payload: unknown): Promise<{
        client_id: string;
        return_reference: string;
        refund_minor: number;
        status: string;
      }>;
      voidSale(payload: unknown): Promise<{
        client_id: string;
        void_reference: string;
        refund_paid_minor: number;
        due_adjusted_minor: number;
      }>;
      listSales(): Promise<Sale[]>;
      getSale(saleId: string): Promise<{
        sale: Sale;
        items: SaleItem[];
        returns: SaleReturn[];
        void_record: SaleVoid | null;
      }>;
      receiveStock(payload: unknown): Promise<{
        client_id: string;
        receipt_reference: string;
        total: number;
        unit_client_id: string | null;
      }>;
    };
  }
}

type Unit = {
  client_id: string;
  name: string;
  qty_in_base: number;
  price_minor: number | null;
  is_sellable: number;
  is_default: number;
};

type Medicine = {
  client_id: string;
  name: string;
  barcode: string;
  stock_quantity: number;
  minimum_price_minor: number | null;
  mrp_minor: number | null;
  strength: string;
  dosage_form: string;
  units: Unit[];
};

type BasketLine = Medicine & { unit: Unit; quantity: number };

const basketLineKey = (line: BasketLine) =>
  `${line.client_id}:${line.unit.client_id}`;

type DesktopCustomer = {
  client_id: string;
  name: string;
  phone: string | null;
  due_balance_minor: number;
};

type CustomerDueSale = {
  client_id: string;
  invoice_reference: string | null;
  due_minor: number;
  created_at: string;
  status: string;
  medicines: string | null;
};

type DueCollectionResult = {
  client_id: string;
  receipt_reference: string;
  customer_name: string;
  remaining_balance_minor: number;
};

type CheckoutResult = {
  client_id: string;
  invoice_reference: string;
  total: number;
  paid: number;
  due: number;
  change: number;
  payment_method: string;
  customer_name: string | null;
  customer_phone: string | null;
  amount_tendered: number | null;
};

type Sale = {
  client_id: string;
  invoice_reference: string;
  status: string;
  payment_method: string;
  gross_total_minor: number;
  discount_minor?: number;
  paid_minor: number;
  due_minor: number;
  created_at: string;
  item_count?: number;
  amount_tendered_minor?: number | null;
  change_minor?: number;
  bkash_trx_id?: string | null;
  bank_name?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  customer_due_balance_minor?: number | null;
  voided_at?: string | null;
  void_reason?: string | null;
};

type SaleItem = {
  client_id: string;
  variant_name: string;
  unit_name: string;
  quantity: number;
  qty_in_base: number;
  unit_price_minor: number;
  line_total_minor?: number | null;
  discount_minor?: number | null;
  returned_quantity?: number;
};

type SaleReturn = {
  client_id: string;
  return_reference: string;
  refund_minor: number;
  refund_method: string;
  reason: string | null;
  created_at: string;
};

type SaleVoid = {
  client_id: string;
  reason: string;
  refund_paid_minor: number;
  due_adjusted_minor: number;
  refund_method: string | null;
  created_at: string;
};

type ReceiveLine = {
  medicine: Medicine;
  unit: Unit;
  quantity: number;
  unit_cost: string;
  batch_no: string;
  expiry_date: string;
  sell_prices: Array<{ unit: Unit; price: string }>;
  minimum_price: string;
  mrp: string;
  prices_open: boolean;
};

type Screen = DesktopScreen;
type ReceiptSnapshot = {
  result: CheckoutResult;
  lines: Array<{
    name: string;
    dosage_form: string;
    unit_name: string;
    quantity: number;
    unit_price_minor: number;
    line_total_minor: number;
  }>;
  subtotal: number;
  discount_minor: number;
  payment_method: string;
  bank_name: string;
  trx_id: string;
  customer_name: string;
  customer_phone: string;
};

const formatMoney = (minor: number | null) =>
  `৳${((minor || 0) / 100).toFixed(2)}`;
const roundUpToWholeTakaMinor = (minor: number) => Math.ceil(minor / 100) * 100;
const formatWholeMoney = (minor: number | null) =>
  `৳${Math.ceil((minor || 0) / 100).toLocaleString('en-US')}`;
const suggestCashAmounts = (totalMinor: number) => {
  const total = totalMinor / 100;
  const notes = [50, 100, 200, 500, 1000];
  const amounts = new Set<number>([500, 1000]);
  const nextHundred = Math.ceil(total / 100) * 100;
  const candidates = [
    ...(total > 0 ? [Math.ceil(total)] : []),
    ...notes.filter((note) => note >= total),
    ...(nextHundred > total ? [nextHundred] : []),
  ];
  for (const amount of candidates) {
    if (amounts.size >= 6) break;
    amounts.add(amount);
  }
  return [...amounts].sort((a, b) => a - b).slice(0, 6);
};
const todayInDhaka = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(
    new Date(),
  );
const expiryDateFromMonth = (month: string) => {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return undefined;
  const lastDay = new Date(Number(match[1]), Number(match[2]), 0).getDate();
  return `${match[1]}-${match[2]}-${String(lastDay).padStart(2, '0')}`;
};
const hasDesktopBridge = () =>
  typeof window !== 'undefined' && Boolean(window.pharmacyDesktop);

function baseUnitForDosageForm(dosageForm: string): string {
  const form = dosageForm.toLowerCase();
  if (form.includes('tablet')) return 'tablet';
  if (form.includes('capsule')) return 'capsule';
  if (form.includes('injection') || form.includes('infusion')) return 'vial';
  if (form.includes('sachet')) return 'sachet';
  if (
    form.includes('syrup') ||
    form.includes('suspension') ||
    form.includes('solution') ||
    form.includes('drops') ||
    form.includes('emulsion') ||
    form.includes('elixir') ||
    form.includes('mouthwash')
  ) {
    return 'bottle';
  }
  if (
    form.includes('cream') ||
    form.includes('ointment') ||
    form.includes('gel') ||
    form.includes('lotion') ||
    form.includes('paste')
  ) {
    return 'tube';
  }
  if (form.includes('powder')) return 'sachet';
  return 'piece';
}

function playAddTone() {
  const context = new AudioContext();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.value = 880;
  gain.gain.setValueAtTime(0.04, context.currentTime);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.onended = () => void context.close();
  oscillator.start();
  oscillator.stop(context.currentTime + 0.07);
}

function Counter({ role }: { role: 'owner' | 'cashier' }) {
  const [query, setQuery] = useState('');
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [favourites, setFavourites] = useState<Medicine[]>([]);
  const [selectedMedicineId, setSelectedMedicineId] = useState<string | null>(
    null,
  );
  const [selectedUnitIndex, setSelectedUnitIndex] = useState(0);
  const [basket, setBasket] = useState<BasketLine[]>([]);
  const [selectedBasketId, setSelectedBasketId] = useState<string | null>(null);
  const [payment, setPayment] = useState<'cash' | 'bkash' | 'bank' | 'due'>(
    'cash',
  );
  const [tendered, setTendered] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discount, setDiscount] = useState('');
  const [discountType, setDiscountType] = useState<'percentage' | 'flat'>(
    'percentage',
  );
  const [trxId, setTrxId] = useState('');
  const [customerQuery, setCustomerQuery] = useState('');
  const [customers, setCustomers] = useState<DesktopCustomer[]>([]);
  const [selectedCustomer, setSelectedCustomer] =
    useState<DesktopCustomer | null>(null);
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [paidNow, setPaidNow] = useState('');
  const [paidNowMethod, setPaidNowMethod] = useState<'cash' | 'bkash'>('cash');
  const [paidNowTrxId, setPaidNowTrxId] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankNames, setBankNames] = useState<string[]>([]);
  const [soundOn, setSoundOn] = useState(true);
  const [showHeld, setShowHeld] = useState(false);
  const [showCollectDue, setShowCollectDue] = useState(false);
  const [showReturnDialog, setShowReturnDialog] = useState(false);
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState<ReceiptSnapshot | null>(null);
  const [stockInLine, setStockInLine] = useState<BasketLine | null>(null);
  const [stockInAddsToBasket, setStockInAddsToBasket] = useState(false);
  const [stockInPendingSaleQuantity, setStockInPendingSaleQuantity] =
    useState(0);
  const [stockInInitialQuantity, setStockInInitialQuantity] = useState(1);
  const [priceSetupMedicine, setPriceSetupMedicine] = useState<Medicine | null>(
    null,
  );
  const [creatingMedicine, setCreatingMedicine] = useState(false);
  const [held, setHeld] = useState<
    Array<{ client_id: string; basket_json: string; created_at: string }>
  >([]);
  const customerSearchRequest = useRef(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const paymentButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    searchInputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!message.startsWith('Sale completed:')) return;
    const timer = window.setTimeout(() => {
      setMessage((current) => (current === message ? '' : current));
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const search = async (value: string) => {
    setQuery(value);
    if (!hasDesktopBridge()) {
      setMedicines([]);
      setMessage('Local data is available only in the Pharmacy Desktop app.');
      return;
    }
    try {
      const results = await window.pharmacyDesktop.search(value);
      setMedicines(results);
      setSelectedMedicineId(results[0]?.client_id ?? null);
      setSelectedUnitIndex(
        Math.max(
          0,
          results[0]?.units.findIndex((unit) => unit.is_default) ?? 0,
        ),
      );
    } catch (reason) {
      setMedicines([]);
      setMessage(
        reason instanceof Error ? reason.message : 'Medicine search failed',
      );
    }
  };

  const refreshHeld = async () => {
    if (!hasDesktopBridge()) return;
    try {
      setHeld(await window.pharmacyDesktop.listHeld());
    } catch (reason) {
      setMessage(
        reason instanceof Error
          ? reason.message
          : 'Could not load held baskets',
      );
    }
  };

  const refreshFavourites = async () => {
    if (!hasDesktopBridge()) return;
    try {
      setFavourites(await window.pharmacyDesktop.listFavourites());
    } catch (reason) {
      setMessage(
        reason instanceof Error
          ? reason.message
          : 'Could not load most-sold medicines',
      );
    }
  };

  useEffect(() => {
    if (!hasDesktopBridge()) return;
    void search('');
    void refreshFavourites();
    void refreshHeld();
    void window.pharmacyDesktop
      .listBanks()
      .then((banks) => setBankNames(banks.map((bank) => bank.name)))
      .catch((reason: unknown) =>
        setMessage(
          reason instanceof Error ? reason.message : 'Could not load banks',
        ),
      );
  }, []);

  const searchCustomerOptions = async (value: string) => {
    setCustomerQuery(value);
    const requestId = ++customerSearchRequest.current;
    try {
      const results = await window.pharmacyDesktop.searchCustomers(value);
      if (requestId === customerSearchRequest.current) setCustomers(results);
    } catch (reason) {
      setMessage(
        reason instanceof Error ? reason.message : 'Customer search failed',
      );
    }
  };

  const addLine = (medicine: Medicine, unit?: Unit, quantity = 1) => {
    const chosen =
      unit ?? medicine.units.find((row) => row.is_default) ?? medicine.units[0];
    if (!chosen || chosen.price_minor === null || quantity < 1) return;
    if (!canAddUnit(medicine, chosen, quantity)) return;
    setMessage('');
    setSelectedMedicineId(medicine.client_id);
    setSelectedUnitIndex(
      Math.max(
        0,
        medicine.units.findIndex((unit) => unit.client_id === chosen.client_id),
      ),
    );
    setSelectedBasketId(basketLineKey({ ...medicine, unit: chosen, quantity }));
    setBasket((current) => {
      const currentLine = current.find(
        (line) =>
          line.client_id === medicine.client_id &&
          line.unit.client_id === chosen.client_id,
      );
      if (currentLine) {
        return current.map((line) =>
          line === currentLine
            ? { ...line, quantity: line.quantity + quantity }
            : line,
        );
      }
      return [...current, { ...medicine, unit: chosen, quantity }];
    });
    if (soundOn) playAddTone();
  };

  const openStockIn = (
    line: BasketLine,
    addToBasket = false,
    pendingSaleQuantity = 0,
    initialQuantity = Math.max(1, pendingSaleQuantity),
  ) => {
    setStockInLine(line);
    setStockInAddsToBasket(addToBasket);
    setStockInPendingSaleQuantity(pendingSaleQuantity);
    setStockInInitialQuantity(initialQuantity);
  };

  const increaseBasketQuantity = (line: BasketLine) => {
    const otherReserved = basket
      .filter(
        (row) =>
          row.client_id === line.client_id &&
          basketLineKey(row) !== basketLineKey(line),
      )
      .reduce((sum, row) => sum + row.quantity * row.unit.qty_in_base, 0);
    const nextQuantity = line.quantity + 1;
    const availableQuantity = Math.floor(
      Math.max(0, line.stock_quantity - otherReserved) / line.unit.qty_in_base,
    );
    if (nextQuantity > availableQuantity) {
      const quantityToAdd = nextQuantity - availableQuantity;
      if (availableQuantity > 0) {
        setBasket((rows) =>
          rows.map((row) =>
            row === line ? { ...row, quantity: availableQuantity } : row,
          ),
        );
      } else {
        const remainingLines = basket.filter(
          (row) => basketLineKey(row) !== basketLineKey(line),
        );
        setBasket((rows) =>
          rows.filter((row) => basketLineKey(row) !== basketLineKey(line)),
        );
        if (!remainingLines.length) setCustomerPhone('');
        setSelectedBasketId(null);
      }
      openStockIn(line, false, quantityToAdd);
      return;
    }
    setBasket((rows) =>
      rows.map((row) =>
        row === line ? { ...row, quantity: nextQuantity } : row,
      ),
    );
  };

  const chooseMedicine = (medicine: Medicine, unit: Unit) => {
    setSelectedMedicineId(medicine.client_id);
    setSelectedUnitIndex(
      Math.max(
        0,
        medicine.units.findIndex(
          (candidate) => candidate.client_id === unit.client_id,
        ),
      ),
    );
    if (unit.is_sellable !== 1 || unit.price_minor === null) return;
    if (!canAddUnit(medicine, unit)) {
      openStockIn({ ...medicine, unit, quantity: 1 }, true);
      return;
    }
    addLine(medicine, unit);
  };

  const canChooseUnit = (unit: Unit) =>
    unit.is_sellable === 1 && unit.price_minor !== null;

  const canAddUnit = (medicine: Medicine, unit: Unit, quantity = 1) => {
    const usedStock = basket
      .filter((line) => line.client_id === medicine.client_id)
      .reduce((sum, line) => sum + line.quantity * line.unit.qty_in_base, 0);
    return (
      unit.is_sellable === 1 &&
      unit.price_minor !== null &&
      usedStock + unit.qty_in_base * quantity <= medicine.stock_quantity
    );
  };

  const basketQuickAddUnits = (line: BasketLine) => {
    const packUnits = line.units
      .filter(
        (unit) =>
          unit.qty_in_base > 1 &&
          unit.is_sellable === 1 &&
          unit.price_minor !== null,
      )
      .sort((left, right) => {
        const leftIsStrip = /^strips?$/i.test(left.name);
        const rightIsStrip = /^strips?$/i.test(right.name);
        if (leftIsStrip !== rightIsStrip) return leftIsStrip ? -1 : 1;
        return (
          left.qty_in_base - right.qty_in_base ||
          left.name.localeCompare(right.name)
        );
      });
    if (packUnits.length) {
      return packUnits.map((unit) => {
        const baseUnitName =
          line.units.find((row) => row.qty_in_base === 1)?.name ?? 'base units';
        return {
          unit,
          quantity: 1,
          label: `${unit.qty_in_base}+`,
          title: `Add 1 ${unit.name} (${unit.qty_in_base} ${baseUnitName})`,
        };
      });
    }

    const baseUnit = line.units.find(
      (unit) =>
        unit.qty_in_base === 1 &&
        unit.is_sellable === 1 &&
        unit.price_minor !== null,
    );
    if (!baseUnit) return [];
    return [
      {
        unit: baseUnit,
        quantity: 10,
        label: '10+',
        title: `Add 10 ${baseUnit.name} units`,
      },
    ];
  };

  const subtotal = useMemo(
    () =>
      basket.reduce(
        (sum, line) =>
          sum +
          roundUpToWholeTakaMinor(line.quantity * (line.unit.price_minor ?? 0)),
        0,
      ),
    [basket],
  );
  const parsedDiscount = Number(discount);
  const discountError = (() => {
    if (!discount.trim()) return '';
    if (!Number.isFinite(parsedDiscount)) return 'Enter a valid discount';
    if (parsedDiscount < 0) return 'Discount cannot be negative';
    if (discountType === 'percentage' && parsedDiscount > 100) {
      return 'Percentage discount cannot exceed 100%';
    }
    if (discountType === 'flat' && parsedDiscount * 100 > subtotal) {
      return 'Discount cannot exceed the subtotal';
    }
    return '';
  })();
  const requestedDiscountMinor = (() => {
    if (
      !discount.trim() ||
      !Number.isFinite(parsedDiscount) ||
      parsedDiscount <= 0
    ) {
      return 0;
    }

    const subtotalTaka = subtotal / 100;
    const requestedTaka =
      discountType === 'percentage'
        ? Math.ceil(
            Math.round((subtotal * Math.min(parsedDiscount, 100)) / 100) / 100,
          )
        : Math.min(Math.ceil(parsedDiscount), subtotalTaka);
    return requestedTaka * 100;
  })();
  const discountMinor = (() => {
    if (requestedDiscountMinor <= 0) return 0;
    const weights = basket.map((line) =>
      roundUpToWholeTakaMinor(line.quantity * (line.unit.price_minor ?? 0)),
    );
    const subtotalMinor = weights.reduce((sum, weight) => sum + weight, 0);
    if (subtotalMinor <= 0) return 0;
    const requestedTaka = requestedDiscountMinor / 100;
    const exactShares = weights.map(
      (weight) => (requestedTaka * weight) / subtotalMinor,
    );
    const shares = exactShares.map(Math.floor);
    const remainder =
      requestedTaka - shares.reduce((sum, share) => sum + share, 0);
    const remainderOrder = exactShares
      .map((share, index) => ({
        index,
        fraction: share - shares[index],
      }))
      .sort((a, b) => b.fraction - a.fraction);
    for (let index = 0; index < remainder; index += 1) {
      shares[remainderOrder[index % remainderOrder.length].index] += 1;
    }

    return basket.reduce((sum, line, index) => {
      const minimumTotal =
        (line.minimum_price_minor ?? 0) * line.unit.qty_in_base * line.quantity;
      const capacity = Math.floor(
        Math.max(0, weights[index] - minimumTotal) / 100,
      );
      return sum + Math.min(shares[index], capacity) * 100;
    }, 0);
  })();
  const total = subtotal - discountMinor;

  const tenderedValue = tendered.trim();
  const tenderedTaka = /^\d+$/.test(tenderedValue)
    ? Number(tenderedValue)
    : null;
  const tenderedMinor =
    tenderedTaka !== null &&
    Number.isSafeInteger(tenderedTaka) &&
    Number.isSafeInteger(tenderedTaka * 100)
      ? tenderedTaka * 100
      : null;
  const paymentError = (() => {
    if (payment === 'cash') {
      if (!tenderedValue) return 'Enter cash tendered';
      if (tenderedMinor === null) return 'Enter a whole-taka cash amount';
      if (tenderedMinor < total) return 'Cash tendered must cover the total';
    }
    if (payment === 'bank') {
      if (!bankName.trim()) return 'Enter or select a bank';
    }
    if (payment === 'due') {
      if (!selectedCustomer && !addingCustomer) {
        return 'Select or add a customer for a due sale';
      }
      if (selectedCustomer && !selectedCustomer.phone?.trim()) {
        return 'A phone number is required for a due customer';
      }
      if (
        addingCustomer &&
        (!newCustomerName.trim() || !newCustomerPhone.trim())
      ) {
        return 'Enter the customer name and phone number';
      }
      if (paidNow.trim()) {
        const amount = Number(paidNow);
        if (!Number.isFinite(amount) || amount <= 0 || amount * 100 >= total) {
          return 'Part payment must be greater than zero and less than the total';
        }
      }
    }
    return '';
  })();

  const checkout = async () => {
    if (!basket.length || discountError || paymentError) return;
    try {
      const result = await window.pharmacyDesktop.checkout({
        items: basket.map((line) => ({
          variant_id: line.client_id,
          unit_id: line.unit.client_id,
          quantity: line.quantity,
          unit_price: line.unit.price_minor ?? 0,
        })),
        payment_method: payment,
        amount_tendered_minor: tendered.trim()
          ? Math.round(Number(tendered) * 100)
          : total,
        discount_minor: requestedDiscountMinor,
        bkash_trx_id:
          payment === 'bkash'
            ? trxId.trim()
            : payment === 'due' && paidNowMethod === 'bkash'
              ? paidNowTrxId.trim()
              : undefined,
        bank_name: payment === 'bank' ? bankName : undefined,
        customer_client_id:
          payment === 'due' ? selectedCustomer?.client_id : undefined,
        customer:
          payment === 'due' && addingCustomer
            ? { name: newCustomerName.trim(), phone: newCustomerPhone.trim() }
            : undefined,
        customer_phone:
          payment === 'due'
            ? (selectedCustomer?.phone ?? newCustomerPhone.trim())
            : customerPhone.trim(),
        paid_now_minor:
          payment === 'due' && paidNow.trim()
            ? Math.round(Number(paidNow) * 100)
            : undefined,
        paid_now_method: payment === 'due' ? paidNowMethod : undefined,
      });
      setReceipt({
        result,
        lines: basket.map((line) => ({
          name: line.name,
          dosage_form: line.dosage_form,
          unit_name: line.unit.name,
          quantity: line.quantity,
          unit_price_minor: line.unit.price_minor ?? 0,
          line_total_minor: roundUpToWholeTakaMinor(
            line.quantity * (line.unit.price_minor ?? 0),
          ),
        })),
        subtotal,
        discount_minor: discountMinor,
        payment_method: payment,
        bank_name: bankName,
        trx_id: payment === 'bkash' ? trxId : paidNowTrxId,
        customer_name: selectedCustomer?.name ?? newCustomerName.trim(),
        customer_phone:
          payment === 'due'
            ? (selectedCustomer?.phone ?? newCustomerPhone.trim())
            : customerPhone.trim(),
      });
      setMessage(
        `Sale completed: ${result.invoice_reference} · ${formatWholeMoney(result.total)} · Change ${formatWholeMoney(result.change)}`,
      );
      setBasket([]);
      setSelectedBasketId(null);
      setTendered('');
      setCustomerPhone('');
      setDiscount('');
      setDiscountType('percentage');
      setTrxId('');
      setPaidNow('');
      setPaidNowTrxId('');
      setCustomerQuery('');
      setCustomers([]);
      setSelectedCustomer(null);
      setAddingCustomer(false);
      setNewCustomerName('');
      setNewCustomerPhone('');
      setBankName('');
      setPayment('cash');
      setPaidNowMethod('cash');
      await search(query);
      await refreshFavourites();
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Checkout failed');
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('[role="dialog"][aria-modal="true"]')
      ) {
        return;
      }
      if (event.key === 'F2') {
        event.preventDefault();
        searchInputRef.current?.focus();
      } else if (event.key === 'F7') {
        event.preventDefault();
        setShowReturnDialog(true);
      } else if (event.key === 'F4') {
        event.preventDefault();
        paymentButtonRef.current?.scrollIntoView({ block: 'center' });
        paymentButtonRef.current?.focus();
      } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        if (!paymentButtonRef.current?.disabled)
          paymentButtonRef.current?.click();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const hold = async () => {
    if (!basket.length) return;
    try {
      await window.pharmacyDesktop.saveHeld({
        basket,
        discount,
        discountType,
        payment,
        selectedCustomer,
        customerQuery,
        addingCustomer,
        newCustomerName,
        newCustomerPhone,
        paidNow,
        paidNowMethod,
        paidNowTrxId,
        bankName,
        trxId,
        customerPhone,
      });
      setBasket([]);
      setSelectedBasketId(null);
      setDiscount('');
      setDiscountType('percentage');
      setPayment('cash');
      setTendered('');
      setCustomerPhone('');
      setSelectedCustomer(null);
      setCustomerQuery('');
      setAddingCustomer(false);
      setNewCustomerName('');
      setNewCustomerPhone('');
      setPaidNow('');
      setPaidNowMethod('cash');
      setPaidNowTrxId('');
      setBankName('');
      setTrxId('');
      await refreshHeld();
      setMessage('Basket held locally');
    } catch (reason) {
      setMessage(
        reason instanceof Error ? reason.message : 'Could not hold sale',
      );
    }
  };

  const restoreHeld = async (item: {
    client_id: string;
    basket_json: string;
  }) => {
    try {
      const stored = JSON.parse(item.basket_json) as
        | BasketLine[]
        | {
            basket?: BasketLine[];
            discount?: string;
            discountType?: string;
            payment?: 'cash' | 'bkash' | 'bank' | 'due';
            selectedCustomer?: DesktopCustomer | null;
            customerQuery?: string;
            addingCustomer?: boolean;
            newCustomerName?: string;
            newCustomerPhone?: string;
            paidNow?: string;
            paidNowMethod?: 'cash' | 'bkash';
            paidNowTrxId?: string;
            bankName?: string;
            trxId?: string;
            customerPhone?: string;
          };
      const restored = Array.isArray(stored) ? stored : stored.basket;
      if (!restored || !Array.isArray(restored)) {
        setMessage('This held basket is invalid and was not removed');
        return;
      }
      if (basket.length) {
        setMessage('Finish or hold the current basket before resuming another');
        return;
      }
      await window.pharmacyDesktop.deleteHeld(item.client_id);
      setBasket(restored);
      setSelectedBasketId(restored[0] ? basketLineKey(restored[0]) : null);
      if (!Array.isArray(stored)) {
        setDiscount(stored.discount ?? '');
        if (
          stored.discountType === 'percentage' ||
          stored.discountType === 'flat'
        ) {
          setDiscountType(stored.discountType);
        }
        if (
          stored.payment === 'cash' ||
          stored.payment === 'bkash' ||
          stored.payment === 'bank' ||
          stored.payment === 'due'
        ) {
          setPayment(stored.payment);
        }
        setSelectedCustomer(stored.selectedCustomer ?? null);
        setCustomerQuery(stored.customerQuery ?? '');
        setAddingCustomer(stored.addingCustomer ?? false);
        setNewCustomerName(stored.newCustomerName ?? '');
        setNewCustomerPhone(stored.newCustomerPhone ?? '');
        setPaidNow(stored.paidNow ?? '');
        setPaidNowMethod(stored.paidNowMethod ?? 'cash');
        setPaidNowTrxId(stored.paidNowTrxId ?? '');
        setBankName(stored.bankName ?? '');
        setTrxId(stored.trxId ?? '');
        setCustomerPhone(stored.customerPhone ?? '');
      }
      setShowHeld(false);
      await refreshHeld();
    } catch (reason) {
      setMessage(
        reason instanceof Error ? reason.message : 'Could not resume held sale',
      );
    }
  };

  const deleteHeld = async (heldId: string) => {
    try {
      await window.pharmacyDesktop.deleteHeld(heldId);
      await refreshHeld();
    } catch (reason) {
      setMessage(
        reason instanceof Error ? reason.message : 'Could not delete held sale',
      );
    }
  };

  const moveSearchSelection = (direction: -1 | 1) => {
    if (!medicines.length) return;
    const currentIndex = medicines.findIndex(
      (medicine) => medicine.client_id === selectedMedicineId,
    );
    const nextIndex = Math.max(
      0,
      Math.min(
        medicines.length - 1,
        (currentIndex < 0 ? 0 : currentIndex) + direction,
      ),
    );
    const nextMedicine = medicines[nextIndex];
    setSelectedMedicineId(nextMedicine.client_id);
    setSelectedUnitIndex(
      Math.max(
        0,
        nextMedicine.units.findIndex((unit) => unit.is_default),
      ),
    );
  };

  const handleSearchKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === 'Tab' && medicines.length) {
      const selected = medicines.find(
        (medicine) => medicine.client_id === selectedMedicineId,
      );
      if (selected?.units.length) {
        event.preventDefault();
        setSelectedUnitIndex(
          (index) =>
            (index + (event.shiftKey ? -1 : 1) + selected.units.length) %
            selected.units.length,
        );
      }
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!query && basket.length) {
        const currentIndex = basket.findIndex(
          (line) => basketLineKey(line) === selectedBasketId,
        );
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        const nextIndex = Math.max(
          0,
          Math.min(
            basket.length - 1,
            (currentIndex < 0 ? 0 : currentIndex) + direction,
          ),
        );
        setSelectedBasketId(basketLineKey(basket[nextIndex]));
      } else {
        moveSearchSelection(event.key === 'ArrowDown' ? 1 : -1);
      }
      return;
    }

    if (event.key === 'Enter' && !event.ctrlKey) {
      const selected = medicines.find(
        (medicine) => medicine.client_id === selectedMedicineId,
      );
      const unit = selected?.units[selectedUnitIndex];
      if (selected && unit) {
        event.preventDefault();
        chooseMedicine(selected, unit);
      }
    }
  };

  useEffect(() => {
    const handleBasketKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[role="dialog"][aria-modal="true"]')) return;
      const editing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (editing || !selectedBasketId) return;

      const selectedLine = basket.find(
        (line) => basketLineKey(line) === selectedBasketId,
      );
      if (!selectedLine) return;
      if (event.key === 'Delete') {
        event.preventDefault();
        if (basket.length === 1) setCustomerPhone('');
        setBasket((rows) =>
          rows.filter((line) => basketLineKey(line) !== selectedBasketId),
        );
        setSelectedBasketId(null);
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        increaseBasketQuantity(selectedLine);
      } else if (event.key === '-') {
        event.preventDefault();
        setBasket((rows) =>
          rows.map((line) =>
            line === selectedLine
              ? { ...line, quantity: Math.max(1, line.quantity - 1) }
              : line,
          ),
        );
      }
    };
    window.addEventListener('keydown', handleBasketKeyDown);
    return () => window.removeEventListener('keydown', handleBasketKeyDown);
  }, [basket, selectedBasketId, increaseBasketQuantity]);

  return (
    <div className="counter-layout">
      <div className="counter-left-column">
        <Card className="search-panel">
          <CardHeader
            title="Find a medicine"
            description="Search by brand name or ingredient, then select it to add it to the basket."
            action={
              role === 'owner' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setCreatingMedicine(true)}
                >
                  <Plus size={14} aria-hidden /> Add medicine
                </Button>
              ) : null
            }
          />
          <div className="search-box">
            <Search size={17} aria-hidden />
            <Input
              ref={searchInputRef}
              aria-label="Search medicines"
              value={query}
              onChange={(event) => void search(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Start typing — for example “Napa” or “Paracetamol”"
            />
            {query && (
              <button
                type="button"
                className="clear-search"
                aria-label="Clear search"
                onClick={() => void search('')}
              >
                <X size={16} aria-hidden />
              </button>
            )}
          </div>
          {query.trim() && (
            <div className="search-hint">
              <span>↕ choose</span>
              <span>·</span>
              <span>Tab unit</span>
              <span>·</span>
              <span>Enter add / open</span>
            </div>
          )}
          <div className="medicine-list">
            {query.trim() ? (
              <>
                {medicines.map((medicine) => {
                  const defaultUnit =
                    medicine.units.find((unit) => unit.is_default) ??
                    medicine.units[0];
                  const selectedUnit =
                    selectedMedicineId === medicine.client_id
                      ? (medicine.units[selectedUnitIndex] ?? defaultUnit)
                      : defaultUnit;
                  const rowUnit =
                    medicine.stock_quantity <= 0 ? selectedUnit : defaultUnit;
                  return (
                    <article
                      className={`medicine-row${medicine.stock_quantity <= 0 ? ' unavailable' : ''}${selectedMedicineId === medicine.client_id ? ' selected' : ''}`}
                      data-selected={selectedMedicineId === medicine.client_id}
                      key={medicine.client_id}
                    >
                      <button
                        type="button"
                        className="medicine-main"
                        aria-label={
                          rowUnit
                            ? `Add ${medicine.name} to the basket`
                            : `Set price and receive stock for ${medicine.name}`
                        }
                        title={
                          rowUnit
                            ? `Add using ${rowUnit.name}`
                            : 'Set price and receive stock'
                        }
                        disabled={
                          rowUnit !== undefined && !canChooseUnit(rowUnit)
                        }
                        onClick={() => {
                          if (rowUnit) chooseMedicine(medicine, rowUnit);
                          else setPriceSetupMedicine(medicine);
                        }}
                      >
                        <div>
                          <strong>{medicine.name}</strong>
                          {medicine.dosage_form && (
                            <small>{medicine.dosage_form}</small>
                          )}
                        </div>
                        <span
                          className={
                            medicine.stock_quantity > 0
                              ? 'stock-state in-stock'
                              : 'stock-state out-of-stock'
                          }
                        >
                          {medicine.stock_quantity > 0
                            ? 'in stock'
                            : 'Out of stock'}
                        </span>
                      </button>
                      {medicine.stock_quantity <= 0 &&
                      medicine.units.length > 0 ? (
                        <div className="out-of-stock-unit">
                          {medicine.units.length > 1 ? (
                            <select
                              aria-label={`Select unit for ${medicine.name}`}
                              value={selectedUnit?.client_id ?? ''}
                              onChange={(event) => {
                                const unitIndex = medicine.units.findIndex(
                                  (unit) =>
                                    unit.client_id === event.target.value,
                                );
                                if (unitIndex >= 0) {
                                  setSelectedMedicineId(medicine.client_id);
                                  setSelectedUnitIndex(unitIndex);
                                }
                              }}
                            >
                              {medicine.units.map((unit) => (
                                <option
                                  key={unit.client_id}
                                  value={unit.client_id}
                                >
                                  {unit.name}
                                  {unit.qty_in_base > 1
                                    ? ` ×${unit.qty_in_base}`
                                    : ''}{' '}
                                  {formatMoney(unit.price_minor)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span>
                              {medicine.units[0].name}
                              {medicine.units[0].qty_in_base > 1
                                ? ` ×${medicine.units[0].qty_in_base}`
                                : ''}{' '}
                              {formatMoney(medicine.units[0].price_minor)}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="unit-chips">
                          {medicine.units.map((unit, index) => (
                            <button
                              type="button"
                              className={[
                                'unit-chip',
                                unit.is_default ? 'default' : '',
                                selectedMedicineId === medicine.client_id &&
                                selectedUnitIndex === index
                                  ? 'selected'
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              key={unit.client_id}
                              disabled={!canChooseUnit(unit)}
                              onClick={() => {
                                setSelectedMedicineId(medicine.client_id);
                                setSelectedUnitIndex(index);
                                chooseMedicine(medicine, unit);
                              }}
                            >
                              {unit.name}
                              {unit.qty_in_base > 1 && (
                                <span> ×{unit.qty_in_base}</span>
                              )}{' '}
                              {formatMoney(unit.price_minor)}
                            </button>
                          ))}
                          {medicine.units.length === 0 && (
                            <Badge tone="warning">No price set</Badge>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
                {!medicines.length && (
                  <div className="empty-state">No medicines found</div>
                )}
              </>
            ) : null}
          </div>
        </Card>
        {!query.trim() && (
          <section className="favourites-section" aria-label="Sells most">
            <div className="favourites-heading">
              <span className="favourites-heading-icon">
                <TrendingUp size={15} aria-hidden />
              </span>
              <strong>Sells most</strong>
              <span>One tap adds it to the basket.</span>
            </div>
            {favourites.length ? (
              <div className="favourites-grid">
                {favourites.map((medicine, index) => {
                  const unit =
                    medicine.units.find((row) => row.is_default) ??
                    medicine.units[0];
                  if (!unit) return null;
                  const low = medicine.stock_quantity < unit.qty_in_base * 3;
                  return (
                    <button
                      type="button"
                      className="favourite-tile"
                      key={medicine.client_id}
                      disabled={!canChooseUnit(unit)}
                      onClick={() => chooseMedicine(medicine, unit)}
                    >
                      <span className="favourite-tile-icon">
                        <Pill size={16} aria-hidden />
                      </span>
                      <span className="favourite-tile-copy">
                        <span className="favourite-tile-name">
                          {medicine.name}
                        </span>
                        <span
                          className={
                            low ? 'favourite-low-stock' : 'favourite-unit'
                          }
                        >
                          {low
                            ? `Low stock · ${medicine.stock_quantity} left`
                            : unit.name}
                        </span>
                      </span>
                      <span className="favourite-price">
                        {formatMoney(unit.price_minor)}
                      </span>
                      {index < 9 && (
                        <span className="favourite-rank">{index + 1}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="empty-state">
                No local sales in the last 30 days yet.
              </div>
            )}
          </section>
        )}
      </div>

      <Card className={`basket-panel${basket.length === 0 ? ' empty' : ''}`}>
        <CardHeader
          title="Basket"
          description={`${basket.length} ${basket.length === 1 ? 'item' : 'items'}`}
          action={
            <div className="basket-actions">
              <Button
                size="sm"
                variant="ghost"
                title={soundOn ? 'Sound on' : 'Sound off'}
                aria-pressed={soundOn}
                onClick={() => setSoundOn((enabled) => !enabled)}
              >
                {soundOn ? (
                  <Volume2 size={14} aria-hidden />
                ) : (
                  <VolumeX size={14} aria-hidden />
                )}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setShowReturnDialog(true)}
              >
                <Undo2 size={14} aria-hidden /> Return
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setShowCollectDue(true)}
              >
                <UserRound size={14} aria-hidden /> Take due
              </Button>
              {basket.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => void hold()}>
                  <PauseCircle size={14} aria-hidden /> Hold
                </Button>
              )}
              {held.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowHeld((open) => !open)}
                >
                  Held {held.length}
                </Button>
              )}
            </div>
          }
        />
        {showHeld && held.length > 0 && (
          <div className="held-baskets">
            {held.map((item) => (
              <div key={item.client_id}>
                <span>{new Date(item.created_at).toLocaleTimeString()}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={basket.length > 0}
                  onClick={() => void restoreHeld(item)}
                >
                  Resume
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Delete held basket"
                  onClick={() => void deleteHeld(item.client_id)}
                >
                  <Trash2 size={14} aria-hidden />
                </Button>
              </div>
            ))}
          </div>
        )}
        <div className="basket-lines">
          {basket.map((line) => {
            const quickAddUnits = basketQuickAddUnits(line);
            return (
              <div
                className={`basket-line${selectedBasketId === basketLineKey(line) ? ' selected' : ''}`}
                role="group"
                tabIndex={0}
                aria-label={`${line.name} (${line.unit.name}), quantity ${line.quantity}`}
                onClick={() => setSelectedBasketId(basketLineKey(line))}
                onFocus={() => setSelectedBasketId(basketLineKey(line))}
                key={basketLineKey(line)}
              >
                <div className="basket-line-top">
                  <div className="basket-line-copy">
                    <strong>{line.name}</strong>
                    <small>
                      {line.dosage_form && `${line.dosage_form} · `}
                      {formatMoney(line.unit.price_minor)} / {line.unit.name}
                      {line.unit.qty_in_base > 1 &&
                        ` ×${line.unit.qty_in_base}`}
                    </small>
                  </div>
                  <div className="basket-line-actions">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="basket-stock-in-button"
                      onClick={() => openStockIn(line)}
                    >
                      Stock in
                    </Button>
                    <button
                      className="remove-button"
                      type="button"
                      aria-label="Remove item"
                      onClick={() => {
                        if (basket.length === 1) setCustomerPhone('');
                        setBasket((rows) => rows.filter((row) => row !== line));
                        setSelectedBasketId(null);
                      }}
                    >
                      <Trash2 size={16} aria-hidden />
                    </button>
                  </div>
                </div>
                <div className="basket-line-bottom">
                  <div className="quantity-control">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      disabled={line.quantity <= 1}
                      onClick={() =>
                        setBasket((rows) =>
                          rows.map((row) =>
                            row === line
                              ? { ...row, quantity: row.quantity - 1 }
                              : row,
                          ),
                        )
                      }
                    >
                      <Minus size={14} aria-hidden />
                    </button>
                    <span>{line.quantity}</span>
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      onClick={() => increaseBasketQuantity(line)}
                    >
                      <Plus size={14} aria-hidden />
                    </button>
                  </div>
                  <strong>
                    {formatWholeMoney(
                      roundUpToWholeTakaMinor(
                        line.quantity * (line.unit.price_minor ?? 0),
                      ),
                    )}
                  </strong>
                </div>
                {quickAddUnits.length > 0 && (
                  <div
                    className="basket-quick-add"
                    role="group"
                    aria-label={`Quick add units for ${line.name}`}
                  >
                    {quickAddUnits.map(({ unit, quantity, label, title }) => (
                      <button
                        type="button"
                        key={unit.client_id}
                        title={title}
                        aria-label={title}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (canAddUnit(line, unit, quantity)) {
                            addLine(line, unit, quantity);
                            return;
                          }
                          const usedStock = basket
                            .filter((row) => row.client_id === line.client_id)
                            .reduce(
                              (sum, row) =>
                                sum + row.quantity * row.unit.qty_in_base,
                              0,
                            );
                          const availableQuantity = Math.floor(
                            Math.max(0, line.stock_quantity - usedStock) /
                              unit.qty_in_base,
                          );
                          const missingQuantity = Math.max(
                            1,
                            quantity - availableQuantity,
                          );
                          openStockIn(
                            { ...line, unit },
                            false,
                            quantity,
                            missingQuantity,
                          );
                        }}
                      >
                        <span
                          className="basket-quick-add-icon"
                          aria-hidden="true"
                        >
                          +
                        </span>
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {line.quantity * line.unit.qty_in_base >
                  line.stock_quantity && (
                  <p className="basket-stock-warning">
                    Only{' '}
                    {Math.floor(line.stock_quantity / line.unit.qty_in_base)}{' '}
                    {line.unit.name} left in stock. Stock in more before
                    checkout.
                  </p>
                )}
              </div>
            );
          })}
          {!basket.length && (
            <div className="basket-empty-state">
              <span className="basket-empty-icon">
                <ShoppingCart size={20} aria-hidden />
              </span>
              <strong>The basket is empty</strong>
              <span>
                Search for a medicine on the left and select it to add it here.
              </span>
            </div>
          )}
          {basket.length > 0 && (
            <p className="basket-key-hint">
              ↑↓ pick a line · +/- quantity · Delete removes · Ctrl+Enter takes
              payment
            </p>
          )}
        </div>

        {basket.length > 0 && (
          <>
            <div className="discount-control">
              <span>Discount</span>
              <div>
                <select
                  value={discountType}
                  onChange={(event) =>
                    setDiscountType(event.target.value as 'percentage' | 'flat')
                  }
                  aria-label="Discount type"
                >
                  <option value="percentage">%</option>
                  <option value="flat">৳</option>
                </select>
                <Input
                  type="text"
                  inputMode="decimal"
                  value={discount}
                  onChange={(event) => setDiscount(event.target.value)}
                  placeholder="0"
                  aria-label="Discount value"
                />
              </div>
            </div>
            {discountError && <p className="receipt-error">{discountError}</p>}
            <dl className="totals">
              <div>
                <dt>Subtotal</dt>
                <dd>{formatWholeMoney(subtotal)}</dd>
              </div>
              {discountMinor > 0 && (
                <div className="discount-total">
                  <dt>Discount</dt>
                  <dd>−{formatWholeMoney(discountMinor)}</dd>
                </div>
              )}
              <div className="grand-total">
                <dt>Total to pay</dt>
                <dd>{formatWholeMoney(total)}</dd>
              </div>
            </dl>
            <div className="payment-box">
              <span className="payment-heading">How are they paying?</span>
              <div className="payment-grid">
                {(['cash', 'bkash', 'bank', 'due'] as const).map((method) => (
                  <button
                    type="button"
                    className={
                      payment === method
                        ? 'payment-option active'
                        : 'payment-option'
                    }
                    key={method}
                    onClick={() => setPayment(method)}
                  >
                    {method === 'cash' && <Banknote size={16} aria-hidden />}
                    {method === 'bkash' && <Smartphone size={16} aria-hidden />}
                    {method === 'bank' && <Landmark size={16} aria-hidden />}
                    {method === 'due' && <UserRound size={16} aria-hidden />}
                    <span>
                      {method === 'bkash'
                        ? 'bKash'
                        : method[0].toUpperCase() + method.slice(1)}
                    </span>
                  </button>
                ))}
              </div>
              {payment !== 'due' && basket.length > 0 && (
                <label>
                  Customer phone (optional)
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(event) => setCustomerPhone(event.target.value)}
                    maxLength={20}
                    autoComplete="tel"
                    placeholder="Phone number"
                  />
                </label>
              )}
              {payment === 'cash' && (
                <div className="cash-payment-fields">
                  <label>
                    Cash tendered
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={tendered}
                      onChange={(event) => setTendered(event.target.value)}
                      placeholder="0"
                    />
                  </label>
                  <div
                    className="cash-quick-amounts"
                    role="group"
                    aria-label="Quick cash amounts"
                  >
                    {suggestCashAmounts(total).map((amount) => (
                      <button
                        key={amount}
                        type="button"
                        onClick={() => setTendered(String(amount))}
                      >
                        {amount}
                      </button>
                    ))}
                  </div>
                  {tenderedMinor !== null && (
                    <small
                      className={`change-preview ${
                        tenderedMinor < total ? 'is-short' : 'is-change'
                      }`}
                    >
                      {tenderedMinor < total
                        ? `Short by: ${formatMoney(total - tenderedMinor)}`
                        : `Change: ${formatMoney(tenderedMinor - total)}`}
                    </small>
                  )}
                </div>
              )}
              {payment === 'bkash' && (
                <label>
                  bKash TrxID
                  <input
                    value={trxId}
                    onChange={(event) =>
                      setTrxId(event.target.value.toUpperCase())
                    }
                    placeholder="Optional"
                    maxLength={30}
                  />
                </label>
              )}
              {payment === 'bank' && (
                <label>
                  Bank
                  <input
                    list="configured-bank-names"
                    value={bankName}
                    onChange={(event) => setBankName(event.target.value)}
                    placeholder="Type or select bank"
                  />
                  <datalist id="configured-bank-names">
                    {bankNames.map((name) => (
                      <option value={name} key={name} />
                    ))}
                  </datalist>
                </label>
              )}
              {payment === 'due' && (
                <div className="customer-picker">
                  {selectedCustomer ? (
                    <div className="customer-selected">
                      <span>
                        <strong>{selectedCustomer.name}</strong>
                        <small>{selectedCustomer.phone}</small>
                        {selectedCustomer.due_balance_minor > 0 && (
                          <small>
                            Existing due:{' '}
                            {formatMoney(selectedCustomer.due_balance_minor)}
                          </small>
                        )}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setSelectedCustomer(null);
                          void searchCustomerOptions(customerQuery);
                        }}
                      >
                        Change
                      </Button>
                    </div>
                  ) : addingCustomer ? (
                    <div className="new-customer-form">
                      <strong>New customer</strong>
                      <input
                        aria-label="New customer name"
                        value={newCustomerName}
                        onChange={(event) =>
                          setNewCustomerName(event.target.value)
                        }
                        placeholder="Customer name"
                        maxLength={100}
                        required
                      />
                      <input
                        aria-label="New customer phone"
                        value={newCustomerPhone}
                        onChange={(event) =>
                          setNewCustomerPhone(event.target.value)
                        }
                        placeholder="Phone number (required)"
                        inputMode="tel"
                        maxLength={20}
                        required
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setAddingCustomer(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <>
                      <label>
                        Customer by name or phone
                        <input
                          value={customerQuery}
                          onChange={(event) =>
                            void searchCustomerOptions(event.target.value)
                          }
                          onFocus={() =>
                            void searchCustomerOptions(customerQuery)
                          }
                          placeholder="Search customers"
                        />
                      </label>
                      {customers.length > 0 && (
                        <div className="customer-options">
                          {customers.map((customer) => (
                            <button
                              key={customer.client_id}
                              type="button"
                              onClick={() => {
                                setSelectedCustomer(customer);
                                setCustomerQuery('');
                                setCustomers([]);
                              }}
                            >
                              <span>
                                <strong>{customer.name}</strong>
                                <small>{customer.phone || 'No phone'}</small>
                              </span>
                              {customer.due_balance_minor > 0 && (
                                <small>
                                  Due {formatMoney(customer.due_balance_minor)}
                                </small>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const digits = customerQuery.replace(/\D/g, '');
                          setNewCustomerName(
                            digits.length >= 6 ? '' : customerQuery,
                          );
                          setNewCustomerPhone(
                            digits.length >= 6 ? customerQuery : '',
                          );
                          setAddingCustomer(true);
                          setCustomers([]);
                        }}
                      >
                        <Plus size={14} aria-hidden /> Add customer
                      </Button>
                    </>
                  )}
                  {selectedCustomer && (
                    <div className="due-part-payment">
                      <label>
                        Paying now (optional)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={paidNow}
                          onChange={(event) => setPaidNow(event.target.value)}
                          placeholder="0.00"
                        />
                      </label>
                      {paidNow.trim() && (
                        <>
                          <label>
                            Payment method
                            <select
                              value={paidNowMethod}
                              onChange={(event) =>
                                setPaidNowMethod(
                                  event.target.value as 'cash' | 'bkash',
                                )
                              }
                            >
                              <option value="cash">Cash</option>
                              <option value="bkash">bKash</option>
                            </select>
                          </label>
                          {paidNowMethod === 'bkash' && (
                            <label>
                              bKash TrxID
                              <input
                                value={paidNowTrxId}
                                onChange={(event) =>
                                  setPaidNowTrxId(
                                    event.target.value.toUpperCase(),
                                  )
                                }
                                placeholder="Optional"
                                maxLength={30}
                              />
                            </label>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
            {paymentError && (
              <p className="receipt-error" role="alert">
                {paymentError}
              </p>
            )}
            <Button
              ref={paymentButtonRef}
              variant="primary"
              disabled={
                !basket.length || Boolean(paymentError || discountError)
              }
              className="basket-checkout-button"
              onClick={() => void checkout()}
            >
              {payment === 'due' ? 'Record on account' : 'Take payment'} ·{' '}
              {formatWholeMoney(total)}
            </Button>
          </>
        )}
        {message && (
          <div
            className={
              message.startsWith('Sale') ||
              message.startsWith('Stock received') ||
              message.startsWith('Returned')
                ? 'inline-message success'
                : 'inline-message'
            }
          >
            {message}
          </div>
        )}
      </Card>
      {stockInLine && (
        <StockInModal
          item={stockInLine}
          onDismiss={() => {
            setStockInLine(null);
            setStockInAddsToBasket(false);
            setStockInPendingSaleQuantity(0);
            setStockInInitialQuantity(1);
          }}
          onAdded={(quantity, receiptReference) => {
            const addedBaseQuantity = quantity * stockInLine.unit.qty_in_base;
            const updatedMedicine = {
              ...stockInLine,
              stock_quantity: stockInLine.stock_quantity + addedBaseQuantity,
            };
            setMedicines((rows) =>
              rows.map((medicine) =>
                medicine.client_id === stockInLine.client_id
                  ? {
                      ...medicine,
                      stock_quantity: updatedMedicine.stock_quantity,
                    }
                  : medicine,
              ),
            );
            setBasket((rows) => {
              const targetKey = basketLineKey(stockInLine);
              const existingLine = rows.find(
                (line) => basketLineKey(line) === targetKey,
              );
              const reservedByOtherUnits = rows
                .filter(
                  (line) =>
                    line.client_id === stockInLine.client_id &&
                    basketLineKey(line) !== targetKey,
                )
                .reduce(
                  (sum, line) => sum + line.quantity * line.unit.qty_in_base,
                  0,
                );
              const maxQuantity = Math.floor(
                Math.max(
                  0,
                  updatedMedicine.stock_quantity - reservedByOtherUnits,
                ) / stockInLine.unit.qty_in_base,
              );
              const updatedRows = rows.map((line) =>
                line.client_id === stockInLine.client_id
                  ? {
                      ...line,
                      stock_quantity: updatedMedicine.stock_quantity,
                      ...(basketLineKey(line) === targetKey && existingLine
                        ? {
                            quantity:
                              line.quantity +
                              Math.min(
                                stockInPendingSaleQuantity,
                                Math.max(0, maxQuantity - line.quantity),
                              ),
                          }
                        : {}),
                    }
                  : line,
              );
              if (existingLine || stockInPendingSaleQuantity <= 0) {
                return updatedRows;
              }
              const quantityToAdd = Math.min(
                stockInPendingSaleQuantity,
                maxQuantity,
              );
              return quantityToAdd > 0
                ? [
                    ...updatedRows,
                    {
                      ...stockInLine,
                      stock_quantity: updatedMedicine.stock_quantity,
                      quantity: quantityToAdd,
                    },
                  ]
                : updatedRows;
            });
            if (stockInAddsToBasket) {
              addLine(updatedMedicine, stockInLine.unit, quantity);
            }
            void refreshFavourites();
            setMessage(
              stockInAddsToBasket || stockInPendingSaleQuantity > 0
                ? `Stock received locally and added to basket: ${receiptReference}`
                : `Stock received locally: ${receiptReference}`,
            );
            setStockInLine(null);
            setStockInAddsToBasket(false);
            setStockInPendingSaleQuantity(0);
            setStockInInitialQuantity(1);
          }}
          initialQuantity={stockInInitialQuantity}
        />
      )}
      {priceSetupMedicine && (
        <PriceAndStockModal
          item={priceSetupMedicine}
          onDismiss={() => setPriceSetupMedicine(null)}
          onSaved={(result) => {
            const updatedMedicine = {
              ...priceSetupMedicine,
              stock_quantity:
                priceSetupMedicine.stock_quantity + result.quantity,
              units: [result.unit],
            };
            setMedicines((rows) =>
              rows.map((medicine) =>
                medicine.client_id === updatedMedicine.client_id
                  ? updatedMedicine
                  : medicine,
              ),
            );
            setPriceSetupMedicine(null);
            addLine(updatedMedicine, result.unit);
            setMessage(
              `Stock received locally and price set; added to basket: ${result.receiptReference}`,
            );
          }}
        />
      )}
      {creatingMedicine && (
        <NewMedicineModal
          onDismiss={() => setCreatingMedicine(false)}
          onSaved={(medicine) => {
            setCreatingMedicine(false);
            setQuery(medicine.name);
            setMedicines([medicine]);
            setSelectedMedicineId(medicine.client_id);
            setSelectedUnitIndex(0);
            setMessage(
              'Medicine added to the local catalogue. Set its price and stock before selling.',
            );
          }}
        />
      )}
      {showCollectDue && (
        <CollectDueModal onDismiss={() => setShowCollectDue(false)} />
      )}
      {showReturnDialog && (
        <ReturnSaleModal
          onDismiss={() => setShowReturnDialog(false)}
          onComplete={(result) => {
            setMessage(
              `Returned ${result.return_reference} · ${formatWholeMoney(result.refund_minor)}`,
            );
            setShowReturnDialog(false);
          }}
        />
      )}
      {receipt && (
        <SaleReceiptDialog
          receipt={receipt}
          onDismiss={() => setReceipt(null)}
        />
      )}
    </div>
  );
}

function SaleReceiptDialog({
  receipt,
  onDismiss,
}: {
  receipt: ReceiptSnapshot;
  onDismiss: () => void;
}) {
  const { result } = receipt;
  return (
    <div
      className="sale-receipt-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sale-receipt-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onDismiss();
        }
      }}
    >
      <article className="sale-receipt-card">
        <header>
          <strong id="sale-receipt-title">My Pharmacy</strong>
          <small>Local sale · pending synchronization</small>
          <small>{result.invoice_reference}</small>
          <small>{new Date().toLocaleString()}</small>
        </header>
        <div className="sale-receipt-lines">
          {receipt.lines.map((line, index) => (
            <div key={`${line.name}-${index}`}>
              <span>
                <strong>{line.name}</strong>
                <small>
                  {line.dosage_form} · {line.quantity} {line.unit_name} ×{' '}
                  {formatMoney(line.unit_price_minor)}
                </small>
              </span>
              <strong>{formatWholeMoney(line.line_total_minor)}</strong>
            </div>
          ))}
        </div>
        <dl>
          <div>
            <dt>Subtotal</dt>
            <dd>{formatWholeMoney(receipt.subtotal)}</dd>
          </div>
          {receipt.discount_minor > 0 && (
            <div>
              <dt>Discount</dt>
              <dd>−{formatWholeMoney(receipt.discount_minor)}</dd>
            </div>
          )}
          <div className="receipt-total">
            <dt>Total</dt>
            <dd>{formatWholeMoney(result.total)}</dd>
          </div>
          <div>
            <dt>Paid</dt>
            <dd>{formatWholeMoney(result.paid)}</dd>
          </div>
          {receipt.payment_method === 'cash' &&
            result.amount_tendered !== null && (
              <div>
                <dt>Cash received</dt>
                <dd>{formatWholeMoney(result.amount_tendered)}</dd>
              </div>
            )}
          {result.change > 0 && (
            <div>
              <dt>Change</dt>
              <dd>{formatWholeMoney(result.change)}</dd>
            </div>
          )}
          {result.due > 0 && (
            <div>
              <dt>Customer due</dt>
              <dd>{formatWholeMoney(result.due)}</dd>
            </div>
          )}
          <div>
            <dt>Payment</dt>
            <dd>
              {receipt.payment_method === 'bkash'
                ? 'bKash'
                : receipt.payment_method === 'bank'
                  ? `Bank${receipt.bank_name ? ` · ${receipt.bank_name}` : ''}`
                  : receipt.payment_method === 'due'
                    ? 'Due'
                    : 'Cash'}
            </dd>
          </div>
          {receipt.payment_method === 'due' && receipt.customer_name && (
            <div>
              <dt>Customer</dt>
              <dd>
                {receipt.customer_name}
                {receipt.customer_phone ? ` · ${receipt.customer_phone}` : ''}
              </dd>
            </div>
          )}
          {receipt.payment_method !== 'due' && receipt.customer_phone && (
            <div>
              <dt>Customer phone</dt>
              <dd>{receipt.customer_phone}</dd>
            </div>
          )}
          {receipt.trx_id && (
            <div>
              <dt>bKash TrxID</dt>
              <dd>{receipt.trx_id}</dd>
            </div>
          )}
        </dl>
        <footer>
          <span>Thank you</span>
          <small>Local transaction · pending synchronization</small>
        </footer>
        <div className="sale-receipt-actions">
          <Button variant="secondary" onClick={() => window.print()}>
            <Printer size={15} aria-hidden /> Print receipt
          </Button>
          <Button variant="primary" onClick={onDismiss}>
            Next sale
          </Button>
        </div>
      </article>
    </div>
  );
}

function CollectDueModal({ onDismiss }: { onDismiss: () => void }) {
  const [query, setQuery] = useState('');
  const [customers, setCustomers] = useState<DesktopCustomer[]>([]);
  const [selected, setSelected] = useState<DesktopCustomer | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'cash' | 'bkash'>('cash');
  const [trxId, setTrxId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState<DueCollectionResult | null>(null);
  const [dueSales, setDueSales] = useState<CustomerDueSale[]>([]);
  const [dueSalesLoading, setDueSalesLoading] = useState(false);
  const searchRequest = useRef(0);

  useEffect(() => {
    if (!selected) {
      setDueSales([]);
      return;
    }
    let active = true;
    setDueSalesLoading(true);
    void window.pharmacyDesktop
      .listCustomerDueSales(selected.client_id)
      .then((rows) => {
        if (active) setDueSales(rows);
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(
            reason instanceof Error
              ? reason.message
              : 'Could not load the customer’s unpaid invoices',
          );
        }
      })
      .finally(() => {
        if (active) setDueSalesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selected]);

  useEffect(() => {
    const requestId = ++searchRequest.current;
    const timer = setTimeout(() => {
      void window.pharmacyDesktop
        .searchCustomers(query)
        .then((rows) => {
          if (requestId === searchRequest.current) {
            setCustomers(
              rows.filter((customer) => customer.due_balance_minor > 0),
            );
          }
        })
        .catch((reason: unknown) =>
          setError(
            reason instanceof Error ? reason.message : 'Customer search failed',
          ),
        );
    }, 150);
    return () => clearTimeout(timer);
  }, [query]);

  const amountMinor = Math.round(Number(amount) * 100);
  const valid =
    selected !== null &&
    Number.isSafeInteger(amountMinor) &&
    amountMinor > 0 &&
    amountMinor <= (selected?.due_balance_minor ?? 0) &&
    (!success || busy === false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !valid || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await window.pharmacyDesktop.collectDue({
        customer_id: selected.client_id,
        amount_minor: amountMinor,
        method,
        bkash_trx_id: method === 'bkash' ? trxId.trim() : undefined,
      });
      setSuccess(result);
      setSelected({
        ...selected,
        due_balance_minor: result.remaining_balance_minor,
      });
      setAmount('');
      setTrxId('');
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Could not record payment',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="stock-in-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Collect customer due"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onDismiss();
      }}
    >
      <Card className="collect-due-card">
        <CardHeader
          title="Collect customer due"
          description="Find a customer and record a local payment."
          action={
            <Button
              variant="ghost"
              size="sm"
              aria-label="Close"
              onClick={onDismiss}
              disabled={busy}
            >
              <X size={16} aria-hidden />
            </Button>
          }
        />
        <form
          className="collect-due-form"
          onSubmit={(event) => void submit(event)}
        >
          <label>
            Customer
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSelected(null);
                setSuccess(null);
              }}
              placeholder="Search by name or phone"
              disabled={Boolean(success)}
            />
          </label>
          {selected ? (
            <div className="customer-selected">
              <span>
                <strong>{selected.name}</strong>
                <small>{selected.phone}</small>
                <small>Due {formatMoney(selected.due_balance_minor)}</small>
              </span>
              {!success && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelected(null)}
                >
                  Change
                </Button>
              )}
            </div>
          ) : (
            <div className="customer-options">
              {customers.map((customer) => (
                <button
                  key={customer.client_id}
                  type="button"
                  onClick={() => {
                    setSelected(customer);
                    setQuery(customer.name);
                    setError('');
                  }}
                >
                  <span>
                    <strong>{customer.name}</strong>
                    <small>{customer.phone || 'No phone'}</small>
                  </span>
                  <small>{formatMoney(customer.due_balance_minor)}</small>
                </button>
              ))}
              {query && customers.length === 0 && (
                <p className="empty-state">
                  No customers with an outstanding due
                </p>
              )}
            </div>
          )}
          {selected && !success && (
            <>
              <section
                className="customer-due-invoices"
                aria-label="Unpaid invoices"
              >
                <h3>Unpaid invoices</h3>
                {dueSalesLoading ? (
                  <p>Loading invoices…</p>
                ) : dueSales.length ? (
                  <ul>
                    {dueSales.map((sale) => (
                      <li key={sale.client_id}>
                        <span>
                          <strong>
                            {sale.invoice_reference || 'Pending invoice'}
                          </strong>
                          <small>
                            {new Date(sale.created_at).toLocaleDateString()}
                          </small>
                          {sale.medicines && <small>{sale.medicines}</small>}
                        </span>
                        <strong>{formatMoney(sale.due_minor)}</strong>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No unpaid invoices found for this customer.</p>
                )}
              </section>
              <label>
                Amount received
                <input
                  type="number"
                  min="0.01"
                  max={(selected.due_balance_minor / 100).toFixed(2)}
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  required
                />
              </label>
              <label>
                Method
                <select
                  value={method}
                  onChange={(event) =>
                    setMethod(event.target.value as 'cash' | 'bkash')
                  }
                >
                  <option value="cash">Cash</option>
                  <option value="bkash">bKash</option>
                </select>
              </label>
              {method === 'bkash' && (
                <label>
                  bKash TrxID
                  <input
                    value={trxId}
                    onChange={(event) =>
                      setTrxId(event.target.value.toUpperCase())
                    }
                    maxLength={30}
                    placeholder="Optional"
                  />
                </label>
              )}
            </>
          )}
          {success && (
            <p className="inline-message success" role="status">
              Received {success.receipt_reference}. Remaining due:{' '}
              {formatMoney(success.remaining_balance_minor)}
            </p>
          )}
          {error && (
            <p className="receipt-error" role="alert">
              {error}
            </p>
          )}
          <div className="stock-in-actions">
            <Button
              type="button"
              variant="ghost"
              onClick={onDismiss}
              disabled={busy}
            >
              {success ? 'Done' : 'Cancel'}
            </Button>
            {!success && (
              <Button type="submit" disabled={!valid || busy}>
                {busy ? 'Saving…' : 'Record payment'}
              </Button>
            )}
          </div>
        </form>
      </Card>
    </div>
  );
}

function ReturnSaleModal({
  initialSale,
  onDismiss,
  onComplete,
}: {
  initialSale?: {
    sale: Sale;
    items: SaleItem[];
    returns: SaleReturn[];
  };
  onDismiss: () => void;
  onComplete: (result: {
    return_reference: string;
    refund_minor: number;
  }) => void;
}) {
  const [sales, setSales] = useState<Sale[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(initialSale ?? null);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [restock, setRestock] = useState<Record<string, boolean>>(() =>
    initialSale
      ? Object.fromEntries(
          initialSale.items.map((item) => [item.client_id, true]),
        )
      : {},
  );
  const [refundMethod, setRefundMethod] = useState<
    'cash' | 'bkash' | 'due_adjust'
  >(() => (initialSale?.sale.due_minor ? 'due_adjust' : 'cash'));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void window.pharmacyDesktop
      .listSales()
      .then(setSales)
      .catch((cause: unknown) =>
        setError(
          cause instanceof Error ? cause.message : 'Could not load sales',
        ),
      );
  }, []);

  const openSale = async (sale: Sale) => {
    setError('');
    try {
      const detail = await window.pharmacyDesktop.getSale(sale.client_id);
      setSelected(detail);
      setQuantities({});
      setRestock(
        Object.fromEntries(detail.items.map((item) => [item.client_id, true])),
      );
      setRefundMethod(detail.sale.due_minor > 0 ? 'due_adjust' : 'cash');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open sale');
    }
  };

  const remainingItems = selected?.items.filter(
    (item) => item.quantity - (item.returned_quantity ?? 0) > 0,
  );
  const returnableItems = selected?.items.filter(
    (item) => Number(quantities[item.client_id] ?? 0) > 0,
  );
  const canSubmit =
    Boolean(returnableItems?.length) &&
    (refundMethod !== 'due_adjust' || (selected?.sale.due_minor ?? 0) > 0);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !canSubmit || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await window.pharmacyDesktop.returnSale({
        sale_id: selected.sale.client_id,
        items: selected.items
          .filter((item) => Number(quantities[item.client_id] ?? 0) > 0)
          .map((item) => ({
            sale_item_id: item.client_id,
            quantity: Number(quantities[item.client_id]),
            restock: restock[item.client_id] ?? false,
          })),
        refund_method: refundMethod,
        reason: reason.trim() || undefined,
      });
      onComplete(result);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Could not return items',
      );
      setBusy(false);
    }
  };

  const filteredSales = sales.filter(
    (sale) =>
      (sale.invoice_reference ?? '')
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      sale.status !== 'voided' &&
      sale.status !== 'returned',
  );

  return (
    <div
      className="stock-in-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Return sale items"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onDismiss();
      }}
    >
      <Card className="return-sale-card">
        <CardHeader
          title={selected ? 'Return items' : 'Find sale to return'}
          description={
            selected
              ? selected.sale.invoice_reference
              : 'Search by local invoice number'
          }
          action={
            <Button
              variant="ghost"
              size="sm"
              aria-label="Close"
              onClick={onDismiss}
              disabled={busy}
            >
              <X size={16} aria-hidden />
            </Button>
          }
        />
        {!selected ? (
          <div className="return-sale-search">
            <Input
              aria-label="Search sales to return"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Invoice number"
              autoFocus
            />
            <div className="return-sale-options">
              {filteredSales.map((sale) => (
                <button
                  type="button"
                  key={sale.client_id}
                  onClick={() => void openSale(sale)}
                >
                  <span>
                    <strong>{sale.invoice_reference}</strong>
                    <small>{new Date(sale.created_at).toLocaleString()}</small>
                  </span>
                  <strong>{formatMoney(sale.gross_total_minor)}</strong>
                </button>
              ))}
              {filteredSales.length === 0 && (
                <p className="empty-state">No returnable sales found</p>
              )}
            </div>
          </div>
        ) : (
          <form
            className="return-sale-form"
            onSubmit={(event) => void submit(event)}
          >
            <div className="return-sale-selected">
              <span>{selected.sale.invoice_reference}</span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setSelected(null)}
                disabled={busy}
              >
                Change sale
              </Button>
            </div>
            <div className="return-sale-lines">
              {remainingItems?.map((item) => {
                const remaining = item.quantity - (item.returned_quantity ?? 0);
                return (
                  <div key={item.client_id}>
                    <span>
                      <strong>{item.variant_name}</strong>
                      <small>
                        {remaining} {item.unit_name} remaining
                      </small>
                    </span>
                    <label>
                      Qty
                      <input
                        type="number"
                        min="0"
                        max={remaining}
                        step="1"
                        value={quantities[item.client_id] ?? ''}
                        onChange={(event) =>
                          setQuantities((current) => ({
                            ...current,
                            [item.client_id]: event.target.value,
                          }))
                        }
                      />
                    </label>
                    <label className="restock-choice">
                      <input
                        type="checkbox"
                        checked={restock[item.client_id] ?? true}
                        onChange={(event) =>
                          setRestock((current) => ({
                            ...current,
                            [item.client_id]: event.target.checked,
                          }))
                        }
                      />
                      Restock
                    </label>
                  </div>
                );
              })}
              {remainingItems?.length === 0 && (
                <p className="empty-state">
                  All items on this sale were returned
                </p>
              )}
            </div>
            <label>
              Refund method
              <select
                value={refundMethod}
                onChange={(event) =>
                  setRefundMethod(
                    event.target.value as 'cash' | 'bkash' | 'due_adjust',
                  )
                }
              >
                <option value="cash">Cash</option>
                <option value="bkash">bKash</option>
                <option value="due_adjust">Adjust customer due</option>
              </select>
            </label>
            <label>
              Reason (optional)
              <input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={255}
              />
            </label>
            {error && (
              <p className="receipt-error" role="alert">
                {error}
              </p>
            )}
            <div className="stock-in-actions">
              <Button
                type="button"
                variant="ghost"
                onClick={onDismiss}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={!canSubmit || busy}>
                {busy ? 'Saving…' : 'Confirm return'}
              </Button>
            </div>
          </form>
        )}
        {error && !selected && (
          <p className="receipt-error return-sale-error" role="alert">
            {error}
          </p>
        )}
      </Card>
    </div>
  );
}

function VoidSaleModal({
  sale,
  onDismiss,
  onComplete,
}: {
  sale: Sale;
  onDismiss: () => void;
  onComplete: (result: {
    void_reference: string;
    refund_paid_minor: number;
  }) => void;
}) {
  const [reason, setReason] = useState('');
  const [refundMethod, setRefundMethod] = useState<'cash' | 'bkash'>('cash');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!reason.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await window.pharmacyDesktop.voidSale({
        sale_id: sale.client_id,
        reason: reason.trim(),
        refund_method: sale.paid_minor > 0 ? refundMethod : undefined,
      });
      onComplete(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not void sale');
      setBusy(false);
    }
  };

  return (
    <div
      className="stock-in-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Void sale"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onDismiss();
      }}
    >
      <Card className="void-sale-card">
        <CardHeader
          title="Void sale"
          description={sale.invoice_reference}
          action={
            <Button
              variant="ghost"
              size="sm"
              aria-label="Close"
              onClick={onDismiss}
              disabled={busy}
            >
              <X size={16} aria-hidden />
            </Button>
          }
        />
        <form
          className="void-sale-form"
          onSubmit={(event) => void submit(event)}
        >
          <p>
            This restores the sold stock and adjusts any customer due. The
            action is retained in local sales history.
          </p>
          {sale.paid_minor > 0 && (
            <label>
              Refund paid amount ({formatMoney(sale.paid_minor)})
              <select
                value={refundMethod}
                onChange={(event) =>
                  setRefundMethod(event.target.value as 'cash' | 'bkash')
                }
              >
                <option value="cash">Cash</option>
                <option value="bkash">bKash</option>
              </select>
            </label>
          )}
          {sale.due_minor > 0 && (
            <p className="void-sale-due">
              Customer due to adjust: {formatMoney(sale.due_minor)}
            </p>
          )}
          <label>
            Reason
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={255}
              required
              rows={3}
            />
          </label>
          {error && (
            <p className="receipt-error" role="alert">
              {error}
            </p>
          )}
          <div className="stock-in-actions">
            <Button
              type="button"
              variant="ghost"
              onClick={onDismiss}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={!reason.trim() || busy}
            >
              {busy ? 'Voiding…' : 'Confirm void'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

function StockInModal({
  item,
  onDismiss,
  onAdded,
  initialQuantity,
}: {
  item: BasketLine;
  onDismiss: () => void;
  onAdded: (quantity: number, receiptReference: string) => void;
  initialQuantity: number;
}) {
  const [source, setSource] = useState<'borrow' | 'uncounted_old'>('borrow');
  const [quantity, setQuantity] = useState(String(initialQuantity));
  const [storeName, setStoreName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const parsedQuantity = Number(quantity);
  const valid =
    Number.isInteger(parsedQuantity) &&
    parsedQuantity >= 1 &&
    (source !== 'borrow' || storeName.trim().length > 0);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || submitting) return;
    setSubmitting(true);
    setError('');

    try {
      const result = await window.pharmacyDesktop.receiveStock({
        source_type: source,
        ...(source === 'borrow' ? { source_name: storeName.trim() } : {}),
        received_at: new Date().toISOString().slice(0, 10),
        items: [
          {
            variant_id: item.client_id,
            name: item.name,
            unit_name: item.unit.name,
            quantity: parsedQuantity,
            qty_in_base: item.unit.qty_in_base,
            unit_cost: 0,
          },
        ],
      });
      onAdded(parsedQuantity, result.receipt_reference);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Stock receipt failed.',
      );
      setSubmitting(false);
    }
  };

  return (
    <div
      className="stock-in-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-in-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onDismiss();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape' && !submitting) {
          event.preventDefault();
          onDismiss();
          return;
        }
        if (event.key === 'Tab') {
          const focusable = Array.from(
            dialogRef.current?.querySelectorAll<HTMLElement>(
              'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ) ?? [],
          ).filter((element) => element.offsetParent !== null);
          if (focusable.length === 0) {
            event.preventDefault();
            return;
          }
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      }}
    >
      <div ref={dialogRef} className="stock-in-dialog">
        <Card className="stock-in-dialog-card">
          <div className="stock-in-heading">
            <div>
              <h2 id="stock-in-title">
                {item.stock_quantity > 0
                  ? 'Add more stock'
                  : 'Add out-of-stock item'}
              </h2>
              <p>{item.name}</p>
              <small>
                {[item.dosage_form, item.strength].filter(Boolean).join(' · ')}
              </small>
              <small className="stock-in-unit">
                {item.unit.name}
                {item.unit.qty_in_base > 1
                  ? ` ×${item.unit.qty_in_base}`
                  : ''}{' '}
                · {formatMoney(item.unit.price_minor)}
              </small>
            </div>
            <button
              type="button"
              className="stock-in-close"
              aria-label="Close"
              disabled={submitting}
              onClick={onDismiss}
            >
              <X size={16} aria-hidden />
            </button>
          </div>
          <form
            className="stock-in-form"
            onSubmit={(event) => void submit(event)}
          >
            <label>
              Source
              <select
                autoFocus
                value={source}
                onChange={(event) => {
                  if (
                    event.target.value === 'borrow' ||
                    event.target.value === 'uncounted_old'
                  ) {
                    setSource(event.target.value);
                  }
                }}
              >
                <option value="borrow">Borrow from another store</option>
                <option value="uncounted_old">Old stock</option>
              </select>
            </label>
            <label>
              Quantity · {item.unit.name}
              <input
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </label>
            {source === 'borrow' && (
              <label>
                Store name
                <input
                  type="text"
                  value={storeName}
                  onChange={(event) => setStoreName(event.target.value)}
                  maxLength={100}
                  autoComplete="off"
                  required
                />
              </label>
            )}
            {error && (
              <p className="stock-in-error" role="alert">
                {error}
              </p>
            )}
            <div className="stock-in-actions">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={onDismiss}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={!valid || submitting}>
                {submitting ? 'Stocking in…' : 'Stock in'}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}

function PriceAndStockModal({
  item,
  onDismiss,
  onSaved,
}: {
  item: Medicine;
  onDismiss: () => void;
  onSaved: (result: {
    quantity: number;
    receiptReference: string;
    unit: Unit;
  }) => void;
}) {
  const [sellingPrice, setSellingPrice] = useState('');
  const [purchaseCost, setPurchaseCost] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const unitName = baseUnitForDosageForm(item.dosage_form);
  const sellingMinor = Math.round(Number(sellingPrice) * 100);
  const costMinor = Math.round(Number(purchaseCost) * 100);
  const belowMinimum =
    sellingPrice.trim() !== '' &&
    item.minimum_price_minor !== null &&
    sellingMinor < item.minimum_price_minor;
  const parsedQuantity = Number(quantity);
  const validMoney = (value: string) =>
    /^\d{1,8}(?:\.\d{1,2})?$/.test(value.trim());
  const valid =
    validMoney(sellingPrice) &&
    validMoney(purchaseCost) &&
    Number.isSafeInteger(parsedQuantity) &&
    parsedQuantity > 0 &&
    Number.isSafeInteger(sellingMinor) &&
    Number.isSafeInteger(costMinor) &&
    Number.isSafeInteger(costMinor * parsedQuantity) &&
    !belowMinimum;

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || submitting) return;
    setSubmitting(true);
    setError('');

    try {
      const result = await window.pharmacyDesktop.receiveStock({
        source_type: 'supplier',
        received_at: todayInDhaka(),
        paid_amount: (parsedQuantity * costMinor) / 100,
        paid_method: 'cash',
        paid_from_drawer: true,
        items: [
          {
            variant_id: item.client_id,
            name: item.name,
            unit_name: unitName,
            quantity: parsedQuantity,
            qty_in_base: 1,
            unit_cost: costMinor,
            sell_prices: [
              {
                unit_client_id:
                  item.units.find(
                    (unit) => unit.name === unitName && unit.qty_in_base === 1,
                  )?.client_id ?? crypto.randomUUID(),
                unit_name: unitName,
                qty_in_base: 1,
                price_minor: sellingMinor,
              },
            ],
          },
        ],
      });
      if (!result.unit_client_id) {
        throw new Error(
          'Stock was received, but the selling unit was not saved.',
        );
      }
      onSaved({
        quantity: parsedQuantity,
        receiptReference: result.receipt_reference,
        unit: {
          client_id: result.unit_client_id,
          name: unitName,
          qty_in_base: 1,
          price_minor: sellingMinor,
          is_sellable: 1,
          is_default: 1,
        },
      });
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Price and stock setup failed.',
      );
      setSubmitting(false);
    }
  };

  return (
    <div
      className="stock-in-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="price-stock-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onDismiss();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape' && !submitting) {
          event.preventDefault();
          onDismiss();
          return;
        }
        if (event.key === 'Tab') {
          const focusable = Array.from(
            dialogRef.current?.querySelectorAll<HTMLElement>(
              'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ) ?? [],
          ).filter((element) => element.offsetParent !== null);
          if (focusable.length === 0) {
            event.preventDefault();
            return;
          }
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      }}
    >
      <div ref={dialogRef} className="stock-in-dialog">
        <Card className="stock-in-dialog-card">
          <div className="stock-in-heading">
            <div>
              <h2 id="price-stock-title">Set price and receive stock</h2>
              <p>{item.name}</p>
              <small>
                {[item.dosage_form, item.strength].filter(Boolean).join(' · ')}
              </small>
            </div>
            <button
              type="button"
              className="stock-in-close"
              aria-label="Close"
              disabled={submitting}
              onClick={onDismiss}
            >
              <X size={16} aria-hidden />
            </button>
          </div>
          <form
            className="stock-in-form"
            onSubmit={(event) => void submit(event)}
          >
            <label>
              Selling price · per {unitName}
              <input
                autoFocus
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={sellingPrice}
                onChange={(event) => setSellingPrice(event.target.value)}
                required
              />
            </label>
            {belowMinimum && (
              <p className="stock-in-error" role="alert">
                Selling price cannot be below the configured minimum.
              </p>
            )}
            <label>
              Purchase / cost price · per {unitName}
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={purchaseCost}
                onChange={(event) => setPurchaseCost(event.target.value)}
                required
              />
            </label>
            <label>
              Quantity to receive · {unitName}
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                required
              />
            </label>
            <p className="stock-in-unit">
              The full purchase cost will be recorded as paid in cash.
            </p>
            {error && (
              <p className="stock-in-error" role="alert">
                {error}
              </p>
            )}
            <div className="stock-in-actions">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={onDismiss}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={!valid || submitting}>
                {submitting ? 'Saving…' : 'Set price and receive stock'}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}

function NewMedicineModal({
  onDismiss,
  onSaved,
}: {
  onDismiss: () => void;
  onSaved: (medicine: Medicine) => void;
}) {
  const [brandName, setBrandName] = useState('');
  const [manufacturerName, setManufacturerName] = useState('');
  const [genericName, setGenericName] = useState('');
  const [type, setType] = useState<'allopathic' | 'herbal'>('allopathic');
  const [dosageForm, setDosageForm] = useState('');
  const [strength, setStrength] = useState('');
  const [packSize, setPackSize] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const medicine = await window.pharmacyDesktop.createMedicine({
        brand_name: brandName.trim(),
        manufacturer_name: manufacturerName.trim(),
        generic_name: genericName.trim() || undefined,
        type,
        dosage_form: dosageForm.trim(),
        strength: strength.trim() || undefined,
        pack_size: packSize.trim() || undefined,
        base_unit: baseUnitForDosageForm(dosageForm),
      });
      onSaved(medicine);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Could not add medicine.',
      );
      setSaving(false);
    }
  };

  return (
    <div
      className="stock-in-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Add medicine"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onDismiss();
      }}
    >
      <Card className="new-medicine-dialog">
        <CardHeader
          title="Add medicine"
          description="Create a catalogue entry. Add its selling price and stock before selling."
          action={
            <Button
              variant="ghost"
              size="sm"
              aria-label="Close"
              onClick={onDismiss}
              disabled={saving}
            >
              <X size={16} aria-hidden />
            </Button>
          }
        />
        <form
          className="new-medicine-form"
          onSubmit={(event) => void submit(event)}
        >
          <label>
            Brand name
            <Input
              value={brandName}
              onChange={(event) => setBrandName(event.target.value)}
              maxLength={255}
              required
              autoFocus
            />
          </label>
          <label>
            Manufacturer
            <Input
              value={manufacturerName}
              onChange={(event) => setManufacturerName(event.target.value)}
              maxLength={255}
              required
            />
          </label>
          <label>
            Generic name (optional)
            <Input
              value={genericName}
              onChange={(event) => setGenericName(event.target.value)}
              maxLength={255}
            />
          </label>
          <label>
            Medicine type
            <select
              value={type}
              onChange={(event) =>
                setType(event.target.value as 'allopathic' | 'herbal')
              }
            >
              <option value="allopathic">Allopathic</option>
              <option value="herbal">Herbal</option>
            </select>
          </label>
          <label>
            Dosage form
            <Input
              value={dosageForm}
              onChange={(event) => setDosageForm(event.target.value)}
              maxLength={100}
              placeholder="Tablet, Syrup, Injection…"
              required
            />
          </label>
          <label>
            Strength (optional)
            <Input
              value={strength}
              onChange={(event) => setStrength(event.target.value)}
              maxLength={100}
              placeholder="500 mg"
            />
          </label>
          <label>
            Pack size (optional)
            <Input
              type="number"
              min={1}
              max={100000}
              step={1}
              value={packSize}
              onChange={(event) => setPackSize(event.target.value)}
            />
          </label>
          {error && (
            <p className="receipt-error" role="alert">
              {error}
            </p>
          )}
          <div className="stock-in-actions">
            <Button
              type="button"
              variant="ghost"
              disabled={saving}
              onClick={onDismiss}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Add medicine'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

function ReceiveStock() {
  const [query, setQuery] = useState('');
  const [creatingMedicine, setCreatingMedicine] = useState(false);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [suppliers, setSuppliers] = useState<
    Array<{ client_id: string; name: string; phone: string | null }>
  >([]);
  const [supplierLoadError, setSupplierLoadError] = useState(false);
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [newSupplierName, setNewSupplierName] = useState('');
  const [newSupplierPhone, setNewSupplierPhone] = useState('');
  const [savingSupplier, setSavingSupplier] = useState(false);
  const [supplierError, setSupplierError] = useState('');
  const [lines, setLines] = useState<ReceiveLine[]>([]);
  const [searching, setSearching] = useState(false);
  const [supplierClientId, setSupplierClientId] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [receivedAt, setReceivedAt] = useState(todayInDhaka());
  const [note, setNote] = useState('');
  const [payMode, setPayMode] = useState<'full' | 'partial' | 'credit'>('full');
  const [paidNow, setPaidNow] = useState('');
  const [paidMethod, setPaidMethod] = useState<'cash' | 'bkash'>('cash');
  const [message, setMessage] = useState('');
  const searchRequestId = useRef(0);

  useEffect(() => {
    if (!hasDesktopBridge()) return;
    void window.pharmacyDesktop
      .listSuppliers()
      .then(setSuppliers)
      .catch(() => setSupplierLoadError(true));
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setMedicines([]);
      setSearching(false);
      return;
    }
    if (!hasDesktopBridge()) {
      setMedicines([]);
      setSearching(false);
      setMessage('Local data is available only in the Pharmacy Desktop app.');
      return;
    }

    const requestId = ++searchRequestId.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void window.pharmacyDesktop
        .search(term)
        .then((results) => {
          if (requestId === searchRequestId.current) {
            setMedicines(results);
            setSearching(false);
          }
        })
        .catch((reason: unknown) => {
          if (requestId !== searchRequestId.current) return;
          setMedicines([]);
          setSearching(false);
          setMessage(
            reason instanceof Error
              ? reason.message
              : 'Medicine search failed.',
          );
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      searchRequestId.current += 1;
    };
  }, [query]);

  const search = (value: string) => setQuery(value);

  const selectedSupplier = suppliers.find(
    (supplier) => supplier.client_id === supplierClientId,
  );

  const addSupplier = async () => {
    const name = newSupplierName.trim();
    if (!name) {
      setSupplierError('Enter the supplier name.');
      return;
    }
    setSavingSupplier(true);
    setSupplierError('');
    try {
      const supplier = await window.pharmacyDesktop.createSupplier({
        name,
        phone: newSupplierPhone.trim(),
      });
      setSuppliers((current) =>
        [...current, supplier].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setSupplierLoadError(false);
      setSupplierClientId(supplier.client_id);
      setNewSupplierName('');
      setNewSupplierPhone('');
      setAddingSupplier(false);
    } catch (reason) {
      setSupplierError(
        reason instanceof Error ? reason.message : 'Could not add supplier.',
      );
    } finally {
      setSavingSupplier(false);
    }
  };

  const add = (medicine: Medicine) => {
    const unit =
      medicine.units.find((row) => row.is_default) ?? medicine.units[0];
    if (!unit) return;
    const newLine: ReceiveLine = {
      medicine,
      unit,
      quantity: 1,
      unit_cost: '0',
      batch_no: '',
      expiry_date: '',
      sell_prices: medicine.units
        .filter((row) => row.is_sellable)
        .map((row) => ({
          unit: row,
          price:
            row.price_minor === null ? '' : (row.price_minor / 100).toFixed(2),
        })),
      minimum_price:
        medicine.minimum_price_minor === null
          ? ''
          : (medicine.minimum_price_minor / 100).toFixed(2),
      mrp:
        medicine.mrp_minor === null
          ? ''
          : (medicine.mrp_minor / 100).toFixed(2),
      prices_open: medicine.units.every(
        (row) => !row.is_sellable || row.price_minor === null,
      ),
    };
    const isSameBatch = (line: ReceiveLine) =>
      line.medicine.client_id === newLine.medicine.client_id &&
      line.unit.client_id === newLine.unit.client_id &&
      line.batch_no === newLine.batch_no &&
      line.expiry_date === newLine.expiry_date;
    const isSameLine = (line: ReceiveLine) =>
      isSameBatch(line) &&
      line.unit_cost === newLine.unit_cost &&
      line.minimum_price === newLine.minimum_price &&
      line.mrp === newLine.mrp &&
      line.prices_open === newLine.prices_open &&
      line.sell_prices.length === newLine.sell_prices.length &&
      line.sell_prices.every(
        (price, index) =>
          price.unit.client_id === newLine.sell_prices[index].unit.client_id &&
          price.price === newLine.sell_prices[index].price,
      );

    setLines((current) => {
      const sameBatch = current
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => isSameBatch(line));
      const exactMatches = sameBatch.filter(({ line }) => isSameLine(line));
      const matches = exactMatches.length
        ? exactMatches
        : sameBatch.slice(0, 1);
      if (!matches.length) return [...current, newLine];
      const firstMatch = matches[0].index;
      const quantity =
        matches.reduce((sum, { line }) => sum + line.quantity, 0) + 1;
      return current.flatMap((line, index) => {
        if (!matches.some((match) => match.index === index)) return [line];
        return index === firstMatch ? [{ ...line, quantity }] : [];
      });
    });
  };

  const parseUnitCost = (value: string) =>
    value.trim() === '' ? 0 : Number(value);
  const total = lines.reduce(
    (sum, line) => sum + line.quantity * parseUnitCost(line.unit_cost),
    0,
  );
  const paidAmount =
    payMode === 'full'
      ? total
      : payMode === 'credit'
        ? 0
        : Number(paidNow) || 0;
  const outstanding = Math.max(0, total - paidAmount);
  const paymentError =
    paidAmount > total
      ? 'Paid amount cannot exceed the delivery total.'
      : outstanding > 0 && !selectedSupplier
        ? 'Select a supplier to leave an amount on account.'
        : '';
  const lineError = lines.some((line) => {
    const minimumPrice =
      line.minimum_price.trim() === '' ? null : Number(line.minimum_price);
    const mrp = line.mrp.trim() === '' ? null : Number(line.mrp);
    return (
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      !Number.isFinite(parseUnitCost(line.unit_cost)) ||
      parseUnitCost(line.unit_cost) < 0 ||
      (line.expiry_date !== '' &&
        line.expiry_date < todayInDhaka().slice(0, 7)) ||
      (minimumPrice !== null &&
        (!Number.isFinite(minimumPrice) ||
          minimumPrice < 0 ||
          (mrp !== null && minimumPrice > mrp))) ||
      (mrp !== null && (!Number.isFinite(mrp) || mrp < 0)) ||
      line.sell_prices.some(
        ({ price }) =>
          price.trim() !== '' &&
          (!Number.isFinite(Number(price)) || Number(price) < 0),
      )
    );
  });
  const updateLine = (index: number, patch: Partial<ReceiveLine>) =>
    setLines((current) =>
      current.map((line, lineIndex) =>
        lineIndex === index ? { ...line, ...patch } : line,
      ),
    );

  const receive = async () => {
    if (!lines.length || lineError || paymentError) return;
    try {
      const result = await window.pharmacyDesktop.receiveStock({
        source_type: 'supplier',
        supplier_client_id: selectedSupplier?.client_id,
        supplier_name: selectedSupplier?.name,
        supplier_invoice_no: invoiceNo.trim() || undefined,
        received_at: receivedAt,
        note: note.trim() || undefined,
        paid_amount: paidAmount,
        paid_method: paidMethod,
        items: lines.map((line) => ({
          variant_id: line.medicine.client_id,
          name: line.medicine.name,
          unit_name: line.unit.name,
          quantity: line.quantity,
          qty_in_base: line.unit.qty_in_base,
          unit_cost: Math.round(parseUnitCost(line.unit_cost) * 100),
          batch_no: line.batch_no,
          expiry_date: expiryDateFromMonth(line.expiry_date),
          sell_prices: line.sell_prices
            .filter(
              ({ unit, price }) =>
                price.trim() !== '' &&
                Math.round(Number(price) * 100) !== unit.price_minor,
            )
            .map(({ unit, price }) => ({
              unit_id: unit.client_id,
              unit_client_id: unit.client_id,
              unit_name: unit.name,
              qty_in_base: unit.qty_in_base,
              price_minor: Math.round(Number(price) * 100),
            })),
          minimum_price_minor:
            line.minimum_price.trim() === ''
              ? null
              : Math.round(Number(line.minimum_price) * 100),
          mrp_minor:
            line.mrp.trim() === '' ? null : Math.round(Number(line.mrp) * 100),
        })),
      });
      setMessage(
        `Received ${result.receipt_reference} · ${formatMoney(result.total)}`,
      );
      setMedicines((current) =>
        current.map((medicine) => {
          const receivedLines = lines.filter(
            (line) => line.medicine.client_id === medicine.client_id,
          );
          if (!receivedLines.length) return medicine;
          const latestLine = receivedLines[receivedLines.length - 1];
          const received = receivedLines.reduce(
            (sum, line) => sum + line.quantity * line.unit.qty_in_base,
            0,
          );
          return {
            ...medicine,
            stock_quantity: medicine.stock_quantity + received,
            mrp_minor:
              latestLine.mrp.trim() === ''
                ? null
                : Math.round(Number(latestLine.mrp) * 100),
            minimum_price_minor:
              latestLine.minimum_price.trim() === ''
                ? null
                : Math.round(Number(latestLine.minimum_price) * 100),
            units: medicine.units.map((unit) => {
              const changedPrice = receivedLines
                .flatMap((line) => line.sell_prices)
                .find((price) => price.unit.client_id === unit.client_id);
              return changedPrice && changedPrice.price.trim() !== ''
                ? {
                    ...unit,
                    price_minor: Math.round(Number(changedPrice.price) * 100),
                  }
                : unit;
            }),
          };
        }),
      );
      setLines([]);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Receipt failed.');
    }
  };

  return (
    <div className="stock-layout">
      <div className="stock-left-column">
        <Card className="stock-delivery-card">
          <CardHeader
            title="Delivery details"
            description="Supplier and invoice information for this receipt."
          />
          <CardBody className="receive-fields">
            <div className="supplier-field">
              <label htmlFor="receive-supplier">Supplier</label>
              <div className="supplier-picker-row">
                <select
                  id="receive-supplier"
                  value={supplierClientId}
                  onChange={(event) => {
                    setSupplierClientId(event.target.value);
                    setSupplierError('');
                  }}
                  disabled={supplierLoadError}
                >
                  <option value="">Select a supplier</option>
                  {suppliers.map((supplier) => (
                    <option key={supplier.client_id} value={supplier.client_id}>
                      {supplier.name}
                      {supplier.phone ? ` · ${supplier.phone}` : ''}
                    </option>
                  ))}
                </select>
                <div className="supplier-actions">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setNewSupplierName(selectedSupplier?.name ?? '');
                      setSupplierError('');
                      setAddingSupplier(true);
                    }}
                  >
                    <Plus size={14} aria-hidden /> Add supplier
                  </Button>
                </div>
              </div>
              {supplierLoadError && (
                <small className="supplier-load-hint" role="status">
                  Saved supplier choices are unavailable. Retry the sync before
                  selecting a supplier.
                </small>
              )}
              {supplierError && !addingSupplier && (
                <p className="receipt-error" role="alert">
                  {supplierError}
                </p>
              )}
              {addingSupplier && (
                <div className="supplier-add-form">
                  <label>
                    New supplier name
                    <Input
                      value={newSupplierName}
                      onChange={(event) =>
                        setNewSupplierName(event.target.value)
                      }
                      maxLength={150}
                      autoFocus
                    />
                  </label>
                  <label>
                    Phone (optional)
                    <Input
                      type="tel"
                      value={newSupplierPhone}
                      onChange={(event) =>
                        setNewSupplierPhone(event.target.value)
                      }
                      maxLength={30}
                      autoComplete="tel"
                    />
                  </label>
                  {supplierError && (
                    <p className="receipt-error" role="alert">
                      {supplierError}
                    </p>
                  )}
                  <div className="supplier-add-actions">
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={savingSupplier || !newSupplierName.trim()}
                      onClick={() => void addSupplier()}
                    >
                      {savingSupplier ? 'Adding…' : 'Save supplier'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={savingSupplier}
                      onClick={() => {
                        setAddingSupplier(false);
                        setSupplierError('');
                        setNewSupplierName('');
                        setNewSupplierPhone('');
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
            <label>
              Supplier invoice no.
              <Input
                value={invoiceNo}
                onChange={(event) => setInvoiceNo(event.target.value)}
                placeholder="Optional"
                maxLength={50}
              />
            </label>
            <label>
              Date received
              <Input
                type="date"
                value={receivedAt}
                onChange={(event) => setReceivedAt(event.target.value)}
              />
            </label>
            <label className="note-field">
              Note
              <Input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Optional"
                maxLength={255}
              />
            </label>
          </CardBody>
        </Card>

        <Card className="receive-search">
          <CardHeader
            title="Add medicines"
            description="Search by brand or ingredient, then select to add a line."
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setCreatingMedicine(true)}
              >
                <Plus size={14} aria-hidden /> Add medicine
              </Button>
            }
          />
          <div className="search-box receive-search-box">
            <Search size={17} aria-hidden />
            <Input
              aria-label="Search medicines to receive"
              value={query}
              onChange={(event) => void search(event.target.value)}
              placeholder="Scan the box, or type a name"
              autoFocus
            />
            {searching && (
              <Loader2 className="animate-spin" size={16} aria-hidden />
            )}
            {query && (
              <button
                type="button"
                className="clear-search"
                aria-label="Clear search"
                onClick={() => void search('')}
              >
                <X size={16} aria-hidden />
              </button>
            )}
          </div>
          <div className="medicine-list compact">
            {medicines.map((medicine) => (
              <button
                type="button"
                className="medicine-add"
                key={medicine.client_id}
                onClick={() => add(medicine)}
              >
                <span>
                  <strong>{medicine.name}</strong>
                  <small>
                    {medicine.dosage_form} · {medicine.strength}
                  </small>
                </span>
                <span className="medicine-add-stock">
                  Stock {medicine.stock_quantity}
                </span>
                <Plus size={17} aria-hidden />
              </button>
            ))}
            {query.trim().length >= 2 && !searching && !medicines.length && (
              <div className="receive-search-empty">No medicines found.</div>
            )}
          </div>
        </Card>
        {creatingMedicine && (
          <NewMedicineModal
            onDismiss={() => setCreatingMedicine(false)}
            onSaved={(medicine) => {
              setCreatingMedicine(false);
              setMedicines((current) => [...current, medicine]);
              add(medicine);
              setMessage(
                'Medicine created locally and added to this stock receipt.',
              );
            }}
          />
        )}
      </div>

      <Card className="receipt-panel">
        <CardHeader
          title="Delivery lines"
          description={
            lines.length
              ? `${lines.length} ${lines.length === 1 ? 'item' : 'items'}`
              : 'Add medicines to this receipt.'
          }
        />
        <div className="receipt-lines">
          {lines.map((line, index) => (
            <article
              className="receipt-line"
              key={`${line.medicine.client_id}-${index}`}
            >
              <div className="receipt-line-heading">
                <div>
                  <strong>{line.medicine.name}</strong>
                  <small>
                    {line.medicine.dosage_form} · {line.medicine.strength}
                  </small>
                </div>
                <button
                  type="button"
                  className="remove-button"
                  aria-label={`Remove ${line.medicine.name}`}
                  onClick={() =>
                    setLines((current) =>
                      current.filter((_, lineIndex) => lineIndex !== index),
                    )
                  }
                >
                  <Trash2 size={16} aria-hidden />
                </button>
              </div>
              <div className="receive-line-fields">
                <label>
                  Unit received
                  <select
                    value={line.unit.client_id}
                    onChange={(event) => {
                      const unit = line.medicine.units.find(
                        (candidate) =>
                          candidate.client_id === event.target.value,
                      );
                      if (unit) updateLine(index, { unit });
                    }}
                  >
                    {line.medicine.units.map((unit) => (
                      <option key={unit.client_id} value={unit.client_id}>
                        {unit.name} · ×{unit.qty_in_base}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Quantity
                  <Input
                    type="number"
                    min={1}
                    step={1}
                    value={line.quantity}
                    onChange={(event) =>
                      updateLine(index, {
                        quantity: Number(event.target.value),
                      })
                    }
                  />
                </label>
                <label>
                  Cost per unit
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={line.unit_cost}
                    onChange={(event) =>
                      updateLine(index, {
                        unit_cost: event.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Batch no.
                  <Input
                    value={line.batch_no}
                    onChange={(event) =>
                      updateLine(index, { batch_no: event.target.value })
                    }
                    maxLength={50}
                    placeholder="Optional"
                  />
                </label>
                <label>
                  Expiry month
                  <Input
                    type="month"
                    value={line.expiry_date.slice(0, 7)}
                    onChange={(event) =>
                      updateLine(index, { expiry_date: event.target.value })
                    }
                  />
                </label>
              </div>
              <div className="receive-line-summary">
                <span>
                  = {(line.quantity * line.unit.qty_in_base).toLocaleString()}{' '}
                  base units
                </span>
                <strong>
                  {formatMoney(
                    Math.round(
                      line.quantity * parseUnitCost(line.unit_cost) * 100,
                    ),
                  )}
                </strong>
              </div>
              <div className="receive-pricing">
                <button
                  type="button"
                  aria-expanded={line.prices_open}
                  onClick={() =>
                    updateLine(index, { prices_open: !line.prices_open })
                  }
                >
                  <span>Selling prices</span>
                  <span>{line.prices_open ? 'Hide' : 'Edit prices'}</span>
                </button>
                {line.prices_open && (
                  <div className="receive-price-fields">
                    {line.sell_prices.map((price, priceIndex) => (
                      <label key={price.unit.client_id}>
                        {price.unit.name} price
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={price.price}
                          placeholder="Not set"
                          onChange={(event) =>
                            updateLine(index, {
                              sell_prices: line.sell_prices.map(
                                (current, currentIndex) =>
                                  currentIndex === priceIndex
                                    ? { ...current, price: event.target.value }
                                    : current,
                              ),
                            })
                          }
                        />
                      </label>
                    ))}
                    <label>
                      MRP per base unit
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={line.mrp}
                        onChange={(event) =>
                          updateLine(index, { mrp: event.target.value })
                        }
                      />
                    </label>
                    <label>
                      Minimum price per base unit
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={line.minimum_price}
                        onChange={(event) =>
                          updateLine(index, {
                            minimum_price: event.target.value,
                          })
                        }
                      />
                    </label>
                  </div>
                )}
              </div>
            </article>
          ))}
          {!lines.length && (
            <div className="receipt-empty">
              Search for a medicine and add it to this delivery.
            </div>
          )}
        </div>
        <CardBody className="receipt-summary">
          <div className="receipt-total">
            <span>Total cost</span>
            <strong>{formatMoney(Math.round(total * 100))}</strong>
          </div>
          <div className="receipt-payment">
            <span className="payment-heading">Supplier payment</span>
            <div className="receipt-payment-modes">
              {(['full', 'partial', 'credit'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={payMode === mode}
                  className={payMode === mode ? 'active' : ''}
                  onClick={() => setPayMode(mode)}
                >
                  {mode === 'full'
                    ? 'Paid in full'
                    : mode === 'partial'
                      ? 'Partial'
                      : 'On account'}
                </button>
              ))}
            </div>
            {payMode !== 'credit' && (
              <div className="receipt-payment-fields">
                <label>
                  Paid now
                  <Input
                    type="number"
                    min={0}
                    max={total}
                    step="0.01"
                    value={payMode === 'full' ? total.toFixed(2) : paidNow}
                    disabled={payMode === 'full'}
                    onChange={(event) => setPaidNow(event.target.value)}
                  />
                </label>
                <label>
                  Method
                  <select
                    value={paidMethod}
                    onChange={(event) =>
                      setPaidMethod(event.target.value as 'cash' | 'bkash')
                    }
                  >
                    <option value="cash">Cash</option>
                    <option value="bkash">bKash</option>
                  </select>
                </label>
              </div>
            )}
            {outstanding > 0 && (
              <p className={paymentError ? 'receipt-error' : 'receipt-hint'}>
                {paymentError ||
                  `${formatMoney(Math.round(outstanding * 100))} remains on the supplier account.`}
              </p>
            )}
            {paymentError && !outstanding && (
              <p className="receipt-error">{paymentError}</p>
            )}
          </div>
          {message && (
            <div
              className={
                message.startsWith('Received')
                  ? 'inline-message success'
                  : 'inline-message'
              }
            >
              {message}
            </div>
          )}
          {lineError && (
            <p className="receipt-error">
              Check quantities, costs, and expiry dates before saving.
            </p>
          )}
          <Button
            variant="primary"
            disabled={!lines.length || lineError || Boolean(paymentError)}
            onClick={() => void receive()}
          >
            Confirm receipt
          </Button>
        </CardBody>
      </Card>
    </div>
  );
}

function Sales() {
  const [sales, setSales] = useState<Sale[]>([]);
  const [selected, setSelected] = useState<{
    sale: Sale;
    items: SaleItem[];
    returns: SaleReturn[];
    void_record: SaleVoid | null;
  } | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [error, setError] = useState('');
  const [returning, setReturning] = useState(false);
  const [voiding, setVoiding] = useState(false);

  useEffect(() => {
    if (!hasDesktopBridge()) return;
    void window.pharmacyDesktop
      .listSales()
      .then(setSales)
      .catch((reason: unknown) => {
        setError(
          reason instanceof Error ? reason.message : 'Could not load sales.',
        );
      });
  }, []);
  const open = async (sale: Sale) => {
    try {
      setError('');
      setSelected(await window.pharmacyDesktop.getSale(sale.client_id));
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Could not load this sale.',
      );
    }
  };
  const filtered = sales.filter((sale) => {
    const day = sale.created_at.slice(0, 10);
    return (
      (sale.invoice_reference ?? '')
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (!statusFilter || sale.status === statusFilter) &&
      (!fromDate || day >= fromDate) &&
      (!toDate || day <= toDate)
    );
  });
  const rangeError =
    fromDate && toDate && fromDate > toDate
      ? 'Start date must be on or before end date.'
      : '';
  const statusTone = (
    status: string,
  ): 'danger' | 'warning' | 'info' | 'success' =>
    status === 'voided'
      ? 'danger'
      : status.includes('return')
        ? 'warning'
        : status.includes('pending')
          ? 'info'
          : 'success';
  const statusLabel = (status: string) =>
    status === 'local_pending' ? 'Pending sync' : status.replaceAll('_', ' ');

  if (selected) {
    const returns = selected.returns ?? [];
    const voidRecord = selected.void_record ?? null;
    const discount = selected.sale.discount_minor ?? 0;
    const subtotal = selected.sale.gross_total_minor + discount;
    const sameDhakaDay =
      todayInDhaka() ===
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
      }).format(new Date(selected.sale.created_at));
    const canVoid =
      sameDhakaDay &&
      selected.sale.status !== 'voided' &&
      selected.sale.status !== 'returned' &&
      returns.length === 0;
    return (
      <div className="sales-detail-page">
        <Button
          variant="ghost"
          className="sales-back"
          onClick={() => setSelected(null)}
        >
          <ArrowLeft size={16} aria-hidden /> Back to sales
        </Button>
        <PageHeader
          title={selected.sale.invoice_reference}
          description={`Sold on ${new Date(selected.sale.created_at).toLocaleString()}`}
          action={
            <div className="sales-print-actions">
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer size={15} aria-hidden /> Receipt
              </Button>
              <Button variant="primary" onClick={() => window.print()}>
                <Download size={15} aria-hidden /> Invoice
              </Button>
            </div>
          }
        />
        <div className="sales-detail-status">
          <Badge tone={statusTone(selected.sale.status)}>
            {statusLabel(selected.sale.status)}
          </Badge>
        </div>
        {error && (
          <div
            className={
              error.startsWith('Returned') || error.startsWith('Voided')
                ? 'inline-message success'
                : 'inline-message'
            }
          >
            {error}
          </div>
        )}
        <div className="sales-detail-grid">
          <Card className="sale-items-card">
            <CardHeader
              title="Items sold"
              description="Medicine and quantity recorded on this sale."
            />
            <div className="sale-items-table">
              <div className="sale-items-head">
                <span>Medicine</span>
                <span className="align-right">Price each</span>
                <span className="align-right">Quantity</span>
                <span className="align-right">Line total</span>
              </div>
              {selected.items.map((item) => (
                <div className="sale-items-row" key={item.client_id}>
                  <div>
                    <strong>{item.variant_name}</strong>
                    <small>{item.unit_name}</small>
                  </div>
                  <span className="align-right">
                    {formatMoney(item.unit_price_minor)}
                  </span>
                  <span className="align-right">
                    {item.quantity} {item.unit_name}
                  </span>
                  <strong className="align-right">
                    {formatWholeMoney(
                      item.line_total_minor ??
                        roundUpToWholeTakaMinor(
                          item.quantity * item.unit_price_minor,
                        ),
                    )}
                  </strong>
                </div>
              ))}
            </div>
          </Card>
          <Card className="sale-payment-card">
            <CardHeader title="Payment summary" />
            <CardBody>
              <dl className="sale-money-summary">
                <div>
                  <dt>Subtotal</dt>
                  <dd>{formatWholeMoney(subtotal)}</dd>
                </div>
                <div>
                  <dt>Discount</dt>
                  <dd>
                    {discount > 0 ? `−${formatWholeMoney(discount)}` : 'None'}
                  </dd>
                </div>
                <div className="sale-summary-total">
                  <dt>Total</dt>
                  <dd> {formatWholeMoney(selected.sale.gross_total_minor)}</dd>
                </div>
                <div>
                  <dt>Paid at checkout</dt>
                  <dd> {formatWholeMoney(selected.sale.paid_minor)}</dd>
                </div>
                <div>
                  <dt>Paid by</dt>
                  <dd>
                    {selected.sale.payment_method === 'bkash'
                      ? 'bKash'
                      : selected.sale.payment_method || '—'}
                    {selected.sale.payment_method === 'bank' &&
                    selected.sale.bank_name
                      ? ` · ${selected.sale.bank_name}`
                      : ''}
                  </dd>
                </div>
                {selected.sale.amount_tendered_minor !== null &&
                  selected.sale.amount_tendered_minor !== undefined && (
                    <div>
                      <dt>Cash received</dt>
                      <dd>
                        {formatWholeMoney(selected.sale.amount_tendered_minor)}
                      </dd>
                    </div>
                  )}
                {(selected.sale.change_minor ?? 0) > 0 && (
                  <div>
                    <dt>Change</dt>
                    <dd>{formatWholeMoney(selected.sale.change_minor ?? 0)}</dd>
                  </div>
                )}
                {selected.sale.bkash_trx_id && (
                  <div>
                    <dt>bKash TrxID</dt>
                    <dd>{selected.sale.bkash_trx_id}</dd>
                  </div>
                )}
                {selected.sale.customer_name && (
                  <div>
                    <dt>Customer</dt>
                    <dd>
                      {selected.sale.customer_name}
                      {selected.sale.customer_phone
                        ? ` · ${selected.sale.customer_phone}`
                        : ''}
                    </dd>
                  </div>
                )}
                {!selected.sale.customer_name &&
                  selected.sale.customer_phone && (
                    <div>
                      <dt>Customer phone</dt>
                      <dd>{selected.sale.customer_phone}</dd>
                    </div>
                  )}
                {selected.sale.due_minor > 0 && (
                  <div className="sale-summary-due">
                    <dt>Still owed</dt>
                    <dd>{formatWholeMoney(selected.sale.due_minor)}</dd>
                  </div>
                )}
                {selected.sale.void_reason && (
                  <div>
                    <dt>Void reason</dt>
                    <dd>{selected.sale.void_reason}</dd>
                  </div>
                )}
              </dl>
              <div className="sale-actions">
                <Button
                  variant="secondary"
                  disabled={
                    selected.sale.status === 'voided' ||
                    selected.sale.status === 'returned'
                  }
                  onClick={() => setReturning(true)}
                >
                  Return items
                </Button>
                <Button
                  variant="danger"
                  title={
                    !sameDhakaDay
                      ? 'Only sales from today can be voided'
                      : 'Void sale'
                  }
                  disabled={!canVoid}
                  onClick={() => setVoiding(true)}
                >
                  Void sale
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>
        {returns.length > 0 && (
          <Card className="sale-return-history">
            <CardHeader title="Returns" />
            <div className="sale-return-history-list">
              {returns.map((saleReturn) => (
                <div key={saleReturn.client_id}>
                  <span>
                    <strong>{saleReturn.return_reference}</strong>
                    <small>
                      {new Date(saleReturn.created_at).toLocaleString()} ·{' '}
                      {saleReturn.refund_method.replaceAll('_', ' ')}
                    </small>
                    {saleReturn.reason && <small>{saleReturn.reason}</small>}
                  </span>
                  <strong>{formatWholeMoney(saleReturn.refund_minor)}</strong>
                </div>
              ))}
            </div>
          </Card>
        )}
        {voidRecord && (
          <Card className="sale-return-history">
            <CardHeader
              title="Void record"
              description={new Date(voidRecord.created_at).toLocaleString()}
            />
            <CardBody>
              <p>{voidRecord.reason}</p>
              <p>
                Refunded {formatWholeMoney(voidRecord.refund_paid_minor)}
                {voidRecord.due_adjusted_minor > 0
                  ? ` · Due adjusted ${formatWholeMoney(voidRecord.due_adjusted_minor)}`
                  : ''}
              </p>
            </CardBody>
          </Card>
        )}
        {returning && (
          <ReturnSaleModal
            initialSale={selected}
            onDismiss={() => setReturning(false)}
            onComplete={(result) => {
              setReturning(false);
              setError(
                `Returned ${result.return_reference} · ${formatWholeMoney(result.refund_minor)}`,
              );
              void window.pharmacyDesktop
                .getSale(selected.sale.client_id)
                .then(setSelected)
                .catch((cause: unknown) =>
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : 'Could not refresh sale',
                  ),
                );
              void window.pharmacyDesktop
                .listSales()
                .then(setSales)
                .catch((cause: unknown) =>
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : 'Could not refresh sales',
                  ),
                );
            }}
          />
        )}
        {voiding && (
          <VoidSaleModal
            sale={selected.sale}
            onDismiss={() => setVoiding(false)}
            onComplete={(result) => {
              setVoiding(false);
              setError(
                `Voided ${result.void_reference} · Refunded ${formatWholeMoney(result.refund_paid_minor)}`,
              );
              void window.pharmacyDesktop
                .getSale(selected.sale.client_id)
                .then(setSelected)
                .catch((cause: unknown) =>
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : 'Could not refresh sale',
                  ),
                );
              void window.pharmacyDesktop
                .listSales()
                .then(setSales)
                .catch((cause: unknown) =>
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : 'Could not refresh sales',
                  ),
                );
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="sales-page">
      <PageHeader
        title="Sales"
        description="Search and review completed and locally pending sales."
      />
      <div className="sales-filters">
        <div className="sales-search">
          <Search size={16} aria-hidden />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search invoice number"
            aria-label="Search sales by invoice number"
          />
        </div>
        <label>
          From
          <Input
            type="date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
          />
        </label>
        <label>
          To
          <Input
            type="date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
          />
        </label>
        <label>
          Status
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="">All</option>
            <option value="completed">Completed</option>
            <option value="voided">Voided</option>
            <option value="returned">Returned</option>
            <option value="partial_return">Partially returned</option>
            <option value="local_pending">Pending sync</option>
          </select>
        </label>
      </div>
      {rangeError && <p className="sales-range-error">{rangeError}</p>}
      {error && <div className="inline-message">{error}</div>}
      <Card className="sales-list">
        {filtered.length > 0 ? (
          <div className="sales-table">
            <div className="sales-table-head">
              <span>Invoice</span>
              <span>When</span>
              <span className="align-right">Before discount</span>
              <span className="align-right">Discount</span>
              <span className="align-right">Paid</span>
              <span>Status</span>
              <span>Action</span>
            </div>
            {filtered.map((sale) => {
              const discount = sale.discount_minor ?? 0;
              return (
                <div className="sales-table-row" key={sale.client_id}>
                  <button
                    type="button"
                    className="sales-invoice-link"
                    onClick={() => void open(sale)}
                  >
                    {sale.invoice_reference || 'Pending invoice'}
                  </button>
                  <span className="sales-date">
                    {new Date(sale.created_at).toLocaleString()}
                  </span>
                  <span className="align-right">
                    {formatMoney(sale.gross_total_minor + discount)}
                  </span>
                  <span className="align-right">
                    {discount > 0 ? `−${formatWholeMoney(discount)}` : '—'}
                  </span>
                  <strong className="align-right">
                    {formatMoney(sale.gross_total_minor)}
                  </strong>
                  <span>
                    {sale.status !== 'completed' && (
                      <Badge tone={statusTone(sale.status)}>
                        {statusLabel(sale.status)}
                      </Badge>
                    )}
                  </span>
                  <button
                    type="button"
                    className="sales-view-action"
                    aria-label={`View ${sale.invoice_reference || 'sale'}`}
                    title="View sale"
                    onClick={() => void open(sale)}
                  >
                    <Download size={15} aria-hidden />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="sales-empty">
            <ReceiptText size={24} aria-hidden />
            <strong>
              {query || fromDate || toDate
                ? 'No sales match these filters'
                : 'No sales yet'}
            </strong>
            <span>
              {query || fromDate || toDate
                ? 'Try changing or clearing the search and date range.'
                : 'Completed and locally pending sales will appear here.'}
            </span>
          </div>
        )}
      </Card>
    </div>
  );
}

function App() {
  const [status, setStatus] = useState<DesktopStatus | null>(null);
  const [statusError, setStatusError] = useState('');

  async function loadStatus() {
    try {
      setStatus(await desktopApi.getStatus());
      setStatusError('');
    } catch (reason) {
      setStatusError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  useEffect(() => {
    void loadStatus();
  }, []);

  if (!status) {
    return (
      <main className="desktop-login-loading">
        <p>{statusError || 'Preparing the local pharmacy database…'}</p>
        {statusError ? (
          <Button variant="primary" onClick={() => void loadStatus()}>
            Retry
          </Button>
        ) : null}
      </main>
    );
  }
  if (!status.connected) {
    return <DesktopLogin status={status} onConnected={loadStatus} />;
  }
  return <PharmacyApp role={status.role ?? 'cashier'} />;
}

function PharmacyApp({ role }: { role: 'owner' | 'cashier' }) {
  const [screen, setScreen] = useState<Screen>('Counter');
  const [sidebarCompact, setSidebarCompact] = useState(true);

  return (
    <main
      className={`app-shell${screen === 'Counter' ? ' counter-compact' : ''}${sidebarCompact ? ' sidebar-is-compact' : ''}`}
    >
      <Sidebar
        current={screen}
        role={role}
        compact={sidebarCompact}
        onNavigate={setScreen}
        onToggleCompact={() => setSidebarCompact((compact) => !compact)}
      />
      <section className="workspace">
        <Topbar />
        <div className="content">
          <div
            className={`screen-page${screen === 'Receive stock' ? ' stock-screen-page' : ''}`}
          >
            {screen !== 'Sales' && (
              <PageHeader
                title={
                  screen === 'Receive stock'
                    ? 'Receive stock'
                    : screen === 'Counter'
                      ? 'Counter'
                      : screen
                }
                description={
                  screen === 'Receive stock'
                    ? 'Enter a delivery line by line. Each line becomes a batch with its own expiry date and cost.'
                    : screen === 'Counter'
                      ? 'Add what the customer is buying, then take payment. Nothing is charged until the whole basket goes through.'
                      : 'Search completed and locally pending sales.'
                }
              />
            )}
            <div
              className={`screen-body${screen === 'Receive stock' ? ' stock-screen-body' : ''}`}
            >
              {screen === 'Counter' && <Counter role={role} />}
              {screen === 'Receive stock' && <ReceiveStock />}
              {screen === 'Sales' && <Sales />}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
