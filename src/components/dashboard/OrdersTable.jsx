import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import moment from "moment";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  CreditCard,
  FileText,
  Mail,
  MessageSquarePlus,
  MoreHorizontal,
  Package,
  Loader2,
  RefreshCw,
  Search,
  Smartphone,
  UserRound,
  Workflow,
} from "lucide-react";
import { LoadingSpinner, TableSkeleton } from "./LoadingSkeleton";
import { useScrollToTopOnOpen } from "@/hooks/useScrollToTopOnOpen";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  normalizeOrder,
  STATUS_CONFIG,
  isPaidDisplayStatus,
  isZeroUnpaidOrder,
  resolveRemainingBalance,
  resolveOrderAmounts,
  resolveCompletePaymentDefault,
  canCompletePayment as isCompletablePaymentStatus,
  ROW_TONE_CLASSNAMES,
  formatShortName,
  formatCreatorFirstName,
  resolveInitialStatusLabel,
  inferLegacyInitialStatus,
} from "@/utils/dashboardOrders";
import { getOrderCreatorKey } from "@/utils/orderCreatorFilter";
import { PAYMENT_METHOD_OPTIONS, shouldSkipInvoiceForPaymentMethod } from "@/utils/paymentMethods";
import { resolveMinDueDate } from "@/utils/israelDate";
import EmployeeAssignField from "./EmployeeAssignField";
import OrderActionsMenu from "./OrderActionsMenu";
import OrderCustomerDetails from "./OrderCustomerDetails";
import OrderProductsList from "./OrderProductsList";
import FulfillmentStatusIcon from "./FulfillmentStatusIcon";

const PAGE_SIZE = 8;
const TOP_DIALOG_CONTENT_CLASSNAME =
  "max-w-md top-14 left-[50%] max-h-[min(90vh,calc(100dvh-4rem))] translate-x-[-50%] translate-y-0 overflow-y-auto sm:top-16";

function timelineDotClass(action) {
  switch (action) {
    case "paid":
      return "bg-emerald-500";
    case "whatsapp_pending":
      return "bg-sky-500";
    case "whatsapp_sent_success":
      return "bg-emerald-500";
    case "whatsapp_sent_failed":
      return "bg-red-500";
    case "cancelled":
    case "deleted":
    case "error":
    case "failed":
      return "bg-red-500";
    case "opened":
    case "link_opened":
      return "bg-amber-500";
    case "note":
      return "bg-violet-500";
    case "assignment_changed":
      return "bg-indigo-500";
    case "manual_partial_payment":
      return "bg-teal-500";
    default:
      return "bg-slate-400";
  }
}

function getActorBadgeText(event) {
  if (event.actorType === "customer" || String(event.by || "").includes("לקוח")) return "לקוח/ה";
  if (event.actorType === "system" || String(event.by || "") === "מערכת") return "מערכת";
  return "משתמש/ת מורשה";
}

/** תקציר אירוע לתרשים הזרימה — אירוע "created" מציג את הסטטוס ההתחלתי, לדוגמה "הזמנה נוצרה - שולמה חלקית" */
function formatTimelineEventSummary(event) {
  if (!event) return "אין עדכונים";
  const action = event.action || event.type;
  if (action === "created") {
    const initialStatus = event.initialStatus || inferLegacyInitialStatus(event.detail);
    const label = resolveInitialStatusLabel(initialStatus);
    return label ? `הזמנה נוצרה - ${label}` : "הזמנה נוצרה";
  }
  return event.text || event.detail || "עודכן אירוע בהזמנה";
}

function safeParseJson(value, fallback) {
  if (!value) return fallback;
  if (typeof value !== 'string') return Array.isArray(value) ? value : fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

export default function OrdersTable({
  orders,
  isLoading,
  onCopyToClipboard,
  onResendWhatsapp,
  onDeleteOrder,
  onAddNote,
  onRefresh,
  lastRefreshedAt,
  showProfitColumn = false,
  commissionRate = 0,
  canGenerateInvoices = false,
  onGenerateInvoice,
  onResendInvoice,
  canViewOthers = false,
  employees = [],
  onUpdateAssignment,
  onCompletePartialPayment,
  onApplyPostPaymentChoices,
  onUpdateDeposit,
  onLoadOlderOrders,
  isLoadingOlder = false,
  olderExhausted = false,
  onSearchQueryChange,
  isSearchingOrders = false,
  searchCapped = false,
}) {
  const isMobile = useIsMobile();
  const minDueDate = resolveMinDueDate();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageDraft, setPageDraft] = useState("1");
  const [expandedRowId, setExpandedRowId] = useState(null);
  // מודול 1: עריכת תאריך יעד לתשלום יתרה inline בתוך השורה המורחבת
  const [editingDueDateRowId, setEditingDueDateRowId] = useState(null);
  const [dueDateDraft, setDueDateDraft] = useState("");
  const [deleteOrderState, setDeleteOrderState] = useState(null);
  const [busyAction, setBusyAction] = useState({ type: "", rowId: "" });
  const [noteDrafts, setNoteDrafts] = useState({});
  const [resendConfirmOrder, setResendConfirmOrder] = useState(null);
  const [invoiceOrder, setInvoiceOrder] = useState(null);
  const [invoiceSendByEmail, setInvoiceSendByEmail] = useState(false);
  const [invoiceSendBySMS, setInvoiceSendBySMS] = useState(false);
  const [invoiceDuplicateOrder, setInvoiceDuplicateOrder] = useState(null);
  const [invoiceUnpaidWarningOrder, setInvoiceUnpaidWarningOrder] = useState(null);
  const [resendInvoiceOrder, setResendInvoiceOrder] = useState(null);
  const [resendInvoiceMethod, setResendInvoiceMethod] = useState("email");
  const [resendInvoiceDocId, setResendInvoiceDocId] = useState(null);
  const [assignOrderState, setAssignOrderState] = useState(null);
  const [pendingAssignEmployeeId, setPendingAssignEmployeeId] = useState("");
  const [partialPayOrder, setPartialPayOrder] = useState(null);
  const [partialPayAmount, setPartialPayAmount] = useState("");
  const [partialPayMethod, setPartialPayMethod] = useState("");
  const [partialPayNotes, setPartialPayNotes] = useState("");
  const [partialPayError, setPartialPayError] = useState("");
  // אחרי תשלום מלא: שאלות "לשלוח את ההזמנה?" / "לחבר לתוכנית?"
  const [postPayState, setPostPayState] = useState(null);
  const [postPayShip, setPostPayShip] = useState(true);
  const [postPayProgram, setPostPayProgram] = useState(true);
  const [isSavingPostPay, setIsSavingPostPay] = useState(false);
  const [postPayError, setPostPayError] = useState("");

  const normalizedOrders = useMemo(
    () => (orders || []).map((order) => normalizeOrder(order, { commissionRate })),
    [orders, commissionRate]
  );

  useScrollToTopOnOpen(Boolean(resendConfirmOrder) || Boolean(deleteOrderState) || Boolean(invoiceOrder) || Boolean(invoiceDuplicateOrder) || Boolean(invoiceUnpaidWarningOrder) || Boolean(resendInvoiceOrder) || Boolean(assignOrderState) || Boolean(partialPayOrder));

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return normalizedOrders;
    return normalizedOrders.filter((order) => {
      const name = order.customerName.toLowerCase();
      const phone = String(order.customerPhone || "");
      const email = String(order.customer?.email || order.customerEmail || "").toLowerCase();
      const creator = String(order.creatorName || "").toLowerCase();
      return (
        order.orderNumber.toLowerCase().includes(q) ||
        order.deliveryNumber.toLowerCase().includes(q) ||
        name.includes(q) ||
        phone.includes(q) ||
        email.includes(q) ||
        creator.includes(q)
      );
    });
  }, [normalizedOrders, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => {
    setPage((current) => Math.min(current, totalPages));
  }, [totalPages]);

  useEffect(() => {
    setPageDraft(String(page));
  }, [page]);

  const jumpToPage = () => {
    const next = Number(pageDraft);
    if (!Number.isFinite(next)) {
      setPageDraft(String(page));
      return;
    }
    setPage(Math.min(totalPages, Math.max(1, Math.trunc(next))));
  };

  const handleSearch = (value) => {
    setSearch(value);
    setPage(1);
    onSearchQueryChange?.(value);
  };

  const handleCopyLink = async (order) => {
    if (!order.publicOrderUrl) {
      toast.error("אין קישור זמין להעתקה");
      return;
    }
    await onCopyToClipboard?.(order.publicOrderUrl);
  };

  const runRowAction = async (type, order, action) => {
    try {
      setBusyAction({ type, rowId: order.rowId });
      await action();
    } finally {
      setBusyAction({ type: "", rowId: "" });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteOrderState || !onDeleteOrder) return;
    await runRowAction("delete", deleteOrderState, async () => {
      await onDeleteOrder(deleteOrderState.rowId);
      if (expandedRowId === deleteOrderState.rowId) {
        setExpandedRowId(null);
      }
      setDeleteOrderState(null);
    });
  };

  const openAssignDialog = (order) => {
    setAssignOrderState(order);
    setPendingAssignEmployeeId(getOrderCreatorKey(order));
  };

  const handleConfirmAssign = async () => {
    if (!assignOrderState || !onUpdateAssignment || !pendingAssignEmployeeId) return;
    if (pendingAssignEmployeeId === getOrderCreatorKey(assignOrderState)) {
      toast.error("ההזמנה כבר משויכת לעובד/ת זה/ו");
      return;
    }
    await runRowAction("assign", assignOrderState, async () => {
      await onUpdateAssignment(assignOrderState.rowId, pendingAssignEmployeeId);
      setAssignOrderState(null);
      setPendingAssignEmployeeId("");
    });
  };

  const openDueDateEditor = (order) => {
    setEditingDueDateRowId(order.rowId);
    setDueDateDraft(order.balanceDueDate ? moment(order.balanceDueDate).format("YYYY-MM-DD") : "");
  };

  const closeDueDateEditor = () => {
    setEditingDueDateRowId(null);
    setDueDateDraft("");
  };

  const handleSaveDueDate = async (order) => {
    if (!onUpdateDeposit) return;
    await runRowAction("dueDate", order, async () => {
      await onUpdateDeposit(order.rowId, { balanceDueDate: dueDateDraft || null });
      closeDueDateEditor();
    });
  };

  const openPartialPayDialog = (order) => {
    const remaining = resolveRemainingBalance(order);
    setPartialPayOrder(order);
    setPartialPayAmount(String(resolveCompletePaymentDefault(order)));
    setPartialPayMethod("");
    setPartialPayNotes("");
    setPartialPayError("");
  };

  const handleConfirmPartialPay = async () => {
    if (!partialPayOrder || !onCompletePartialPayment) return;
    const remaining = resolveRemainingBalance(partialPayOrder);
    const amount = Number(partialPayAmount);

    if (!Number.isFinite(amount) || amount <= 0) {
      setPartialPayError("הסכום חייב להיות גדול מ-0");
      return;
    }
    if (amount > remaining + 0.01) {
      setPartialPayError(`הסכום גדול מהיתרה (₪${remaining.toLocaleString("he-IL")})`);
      return;
    }
    if (!partialPayMethod) {
      setPartialPayError("יש לבחור אופן תשלום");
      return;
    }
    setPartialPayError("");

    await runRowAction("partialPay", partialPayOrder, async () => {
      const result = await onCompletePartialPayment(partialPayOrder.rowId, {
        amountPaid: amount,
        paymentMethod: partialPayMethod,
        notes: partialPayNotes,
        generateInvoice: !shouldSkipInvoiceForPaymentMethod(partialPayMethod),
      });
      setPartialPayOrder(null);
      const postPayment = result?.postPayment;
      if (postPayment?.needsChoices && onApplyPostPaymentChoices) {
        setPostPayShip(true);
        setPostPayProgram(true);
        setPostPayError("");
        setPostPayState(postPayment);
      }
    });
  };

  const handleConfirmPostPay = async () => {
    if (!postPayState || !onApplyPostPaymentChoices) return;
    setIsSavingPostPay(true);
    setPostPayError("");
    try {
      const result = await onApplyPostPaymentChoices(postPayState.recordId, {
        ship: postPayState.canShip && !postPayState.shipped && postPayShip,
        connectProgram: postPayState.canConnect && !postPayState.connected && postPayProgram,
      });
      if (result?.link === "sent") toast.success("נשלח ללקוח/ה קישור בוואטסאפ");
      else if (result?.link === "no_phone") toast.error("אין מספר טלפון — הקישור לא נשלח");
      else toast.success("הבחירות נשמרו");
      setPostPayState(null);
    } catch (err) {
      setPostPayError(err?.message || "השמירה לא הושלמה. אפשר ללחוץ שוב על אישור.");
    } finally {
      setIsSavingPostPay(false);
    }
  };

  const handleConfirmResendWhatsapp = async () => {
    if (!resendConfirmOrder || !onResendWhatsapp) return;
    await runRowAction("resend", resendConfirmOrder, async () => {
      await onResendWhatsapp(resendConfirmOrder.rowId);
      setResendConfirmOrder(null);
    });
  };

  const handleSaveNote = async (order) => {
    const noteText = String(noteDrafts[order.rowId] || "").trim();
    if (!noteText || !onAddNote) return;
    await runRowAction("note", order, async () => {
      await onAddNote(order.rowId, noteText);
      setNoteDrafts((prev) => ({ ...prev, [order.rowId]: "" }));
    });
  };

  const getOrderInvoiceDocs = (order) => safeParseJson(order.invoiceDocuments, []);

  const renderInvoiceIndicator = (order, { compact = false } = {}) => {
    const docs = getOrderInvoiceDocs(order);
    if (!docs.length) return null;
    const latestDoc = docs[docs.length - 1];
    const docNumber = latestDoc?.docNumber || latestDoc?.docId || "";
    const docUrl = latestDoc?.url || "";
    const sizeClass = compact ? "h-6 w-6" : "h-7 w-7";
    const iconClass = compact ? "h-3.5 w-3.5" : "h-4 w-4";

    if (docs.length > 1) {
      return (
        <DropdownMenu>
          <TooltipProvider delayDuration={120}>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    onClick={(event) => event.stopPropagation()}
                    className={`relative inline-flex items-center justify-center rounded-md text-emerald-600 transition-colors hover:bg-emerald-50 ${sizeClass}`}
                    aria-label={`${docs.length} חשבוניות`}
                  >
                    <FileText className={iconClass} />
                    <span className="absolute -top-1 -left-1 flex h-3.5 min-w-[0.875rem] items-center justify-center rounded-full bg-emerald-600 px-0.5 text-[9px] font-bold leading-none text-white">
                      {docs.length}
                    </span>
                  </button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="top" dir="rtl">{`${docs.length} חשבוניות קיימות`}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <DropdownMenuContent align="start" dir="rtl" onClick={(event) => event.stopPropagation()}>
            {[...docs].reverse().map((doc) => (
              <DropdownMenuItem
                key={doc.docId || doc.docNumber}
                disabled={!doc.url}
                onClick={() => doc.url && window.open(doc.url, "_blank", "noopener,noreferrer")}
              >
                <FileText className="w-4 h-4" />
                {formatInvoiceDocLabel(doc)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }

    return (
      <TooltipProvider delayDuration={120}>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                if (docUrl) {
                  window.open(docUrl, "_blank", "noopener,noreferrer");
                }
              }}
              disabled={!docUrl}
              className={`inline-flex items-center justify-center rounded-md text-emerald-600 transition-colors hover:bg-emerald-50 disabled:cursor-default disabled:opacity-60 ${sizeClass}`}
              aria-label={docNumber ? `חשבונית מס׳ ${docNumber}` : "חשבונית"}
            >
              <FileText className={iconClass} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" dir="rtl">
            {docNumber ? `חשבונית מס׳ ${docNumber}` : "קיימת חשבונית"}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  };

  const proceedToInvoiceFlow = (order) => {
    const docs = getOrderInvoiceDocs(order);
    if (docs.length > 0) {
      setInvoiceDuplicateOrder(order);
    } else {
      setInvoiceOrder(order);
      setInvoiceSendByEmail(false);
      setInvoiceSendBySMS(false);
    }
  };

  const openInvoiceDialog = (order) => {
    if (!isPaidDisplayStatus(order.displayStatus)) {
      setInvoiceUnpaidWarningOrder(order);
      return;
    }
    proceedToInvoiceFlow(order);
  };

  const handleConfirmUnpaidInvoice = () => {
    const order = invoiceUnpaidWarningOrder;
    if (!order) return;
    setInvoiceUnpaidWarningOrder(null);
    proceedToInvoiceFlow(order);
  };

  const handleConfirmGenerateInvoice = async (forceOverride = false) => {
    const order = forceOverride ? invoiceDuplicateOrder : invoiceOrder;
    if (!order || !onGenerateInvoice) return;
    await runRowAction("invoice", order, async () => {
      const result = await onGenerateInvoice(order.rowId, {
        isSendByEmail: invoiceSendByEmail,
        isSendSMS: invoiceSendBySMS,
        force: forceOverride,
      });
      if (result?.alreadyExists && !forceOverride) {
        setInvoiceOrder(null);
        setInvoiceDuplicateOrder(order);
        return;
      }
      setInvoiceOrder(null);
      setInvoiceDuplicateOrder(null);
    });
  };

  const handleConfirmResendInvoice = async () => {
    if (!resendInvoiceOrder || !onResendInvoice) return;
    const docs = getOrderInvoiceDocs(resendInvoiceOrder);
    const targetDoc = (resendInvoiceDocId != null
      ? docs.find((d) => String(d.docId) === String(resendInvoiceDocId))
      : null) || docs[docs.length - 1];
    if (!targetDoc) return;
    await runRowAction("resendInvoice", resendInvoiceOrder, async () => {
      await onResendInvoice(resendInvoiceOrder.rowId, targetDoc.docId, resendInvoiceMethod);
      setResendInvoiceOrder(null);
      setResendInvoiceDocId(null);
    });
  };

  const formatInvoiceDocLabel = (doc) => {
    const number = doc?.docNumber || doc?.docId || "";
    const date = doc?.createdAt ? moment(doc.createdAt).format("DD/MM/YY") : "";
    return date ? `חשבונית מס׳ ${number} — ${date}` : `חשבונית מס׳ ${number}`;
  };

  const renderAmountCell = (amounts) => {
    if (!amounts) return <span className="text-xs text-slate-400 whitespace-nowrap">—</span>;
    if (amounts.paid > 0.009 && amounts.remaining <= 0.009) {
      return (
        <div className="text-sm font-bold text-emerald-700 tabular-nums">
          ₪{amounts.paid.toLocaleString("he-IL")}
        </div>
      );
    }
    const paidClass = amounts.paid > 0.009 ? "font-semibold text-emerald-700" : "text-slate-400";
    return (
      <div className="leading-tight">
        <div className="text-xs font-semibold text-slate-800 tabular-nums">
          ₪{amounts.price.toLocaleString("he-IL")}
        </div>
        <div className={`text-[10px] tabular-nums ${paidClass}`}>
          ₪{amounts.paid.toLocaleString("he-IL")}
        </div>
      </div>
    );
  };

  const renderRemainingAmountCell = (order, amounts) => {
    if (!amounts) return <span className="text-xs text-slate-400 whitespace-nowrap">—</span>;
    if (isZeroUnpaidOrder(order)) {
      return <span className="text-xs font-semibold whitespace-nowrap text-violet-700">להשלמת פרטים</span>;
    }
    if (amounts.remaining <= 0.009) {
      return <span className="text-xs text-slate-400 whitespace-nowrap">₪0</span>;
    }
    return (
      <span className="text-xs font-semibold whitespace-nowrap tabular-nums text-[#C2410B]">
        ₪{amounts.remaining.toLocaleString("he-IL")}
      </span>
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.35, delay: 0.2 }}
      className="bg-white rounded-2xl border border-slate-200/60 shadow-sm overflow-visible"
    >
      <div className="px-3 py-3 md:px-6 md:py-4 border-b border-slate-100 flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-4 flex-wrap" dir="rtl">
        <div className="flex items-center gap-3 flex-wrap shrink-0">
          <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2 shrink-0">
            <CreditCard className="w-4 h-4 text-slate-400" />
            הזמנות אחרונות
          </h3>
          {lastRefreshedAt && (
            <span className="text-[11px] text-slate-400 whitespace-nowrap">
              עודכן לאחרונה: {moment(lastRefreshedAt).format("DD/MM/YY HH:mm:ss")}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap md:flex-nowrap md:flex-1 md:min-w-0 justify-end">
          {onRefresh && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={isLoading}
              className="h-9 gap-2 border-slate-200 text-slate-600 shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
              ריענון
            </Button>
          )}
          <Badge variant="outline" className="text-slate-500 border-slate-200 text-xs shrink-0">
            {isSearchingOrders ? "מחפש..." : `${filtered.length} הזמנות`}
          </Badge>
          <div className="w-full md:max-w-sm">
            <div className="relative">
              {isSearchingOrders ? (
                <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-slate-400" />
              ) : (
                <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              )}
              <Input
                placeholder="חיפוש לפי שם, טלפון, מס׳ הזמנה..."
                value={search}
                onChange={(e) => handleSearch(e.target.value)}
                className="pr-9 h-9 text-sm border-slate-200 text-right w-full"
                dir="rtl"
              />
            </div>
            {search.trim().length === 1 && (
              <p className="mt-1 text-right text-[11px] text-slate-400">עוד תו אחד לחיפוש גם בהזמנות ישנות</p>
            )}
          </div>
        </div>
      </div>

      {isLoading ? (
        <TableSkeleton rows={5} />
      ) : isSearchingOrders && filtered.length === 0 ? (
        <div className="min-h-[60vh]">
          <LoadingSpinner text="מחפש בכל ההזמנות, כולל ישנות..." />
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-12 text-center">
          <CreditCard className="w-10 h-10 mx-auto mb-3 text-slate-200" />
          <p className="text-sm text-slate-400">{search ? "לא נמצאו תוצאות לחיפוש" : "אין הזמנות עדיין"}</p>
        </div>
      ) : (
        <>
          <Table
            dir="rtl"
            containerClassName="orders-table-scroll"
            className="w-full min-w-0 table-fixed"
          >
              <colgroup>
                <col style={{ width: isMobile ? "12%" : "2.75rem" }} />
                <col style={isMobile ? { width: "16%" } : undefined} />
                <col style={isMobile ? { width: "32%" } : undefined} />
                <col style={isMobile ? { width: "20%" } : undefined} />
                {!isMobile && <col />}
                {!isMobile && showProfitColumn && <col />}
                {!isMobile && <col />}
                {!isMobile && <col />}
                {!isMobile && <col />}
                <col style={isMobile ? { width: "20%" } : undefined} />
                {!isMobile && <col style={{ width: "2.75rem" }} />}
              </colgroup>
              <TableHeader>
                <TableRow className="bg-slate-50/50 hover:bg-slate-50/50">
                  <TableHead className="text-right text-xs font-medium text-slate-500 px-2" />
                  <TableHead className="text-right text-xs font-medium text-slate-500 px-2">תאריך</TableHead>
                  <TableHead className="bg-slate-50 text-right text-xs font-medium text-slate-500 px-2">שם לקוח</TableHead>
                  <TableHead className="text-right text-xs font-medium text-slate-500 px-2">סכום</TableHead>
                  {!isMobile && <TableHead className="text-right text-xs font-medium text-slate-500 px-2">יתרה</TableHead>}
                  {!isMobile && showProfitColumn && (
                    <TableHead className="text-right text-xs font-medium text-slate-500 px-2">רווח</TableHead>
                  )}
                  {!isMobile && <TableHead className="text-right text-xs font-medium text-slate-500 px-2">סטטוס</TableHead>}
                  {!isMobile && <TableHead className="text-center text-xs font-medium text-slate-500 px-2">תוכנית</TableHead>}
                  {!isMobile && <TableHead className="text-center text-xs font-medium text-slate-500 px-2">משלוח</TableHead>}
                  <TableHead className="text-right text-xs font-medium text-slate-500 px-2">
                    <span className="md:hidden">שיוך</span>
                    <span className="hidden md:inline">יצר/ה</span>
                  </TableHead>
                  {!isMobile && <TableHead className="text-left text-xs font-medium text-slate-500 px-2" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginated.map((order) => {
                  const isExpanded = expandedRowId === order.rowId;
                  const isBusy = busyAction.rowId === order.rowId;
                  const isCancelled = order.displayStatus === "cancelled";
                  const isError = order.displayStatus === "error";
                  const amounts = resolveOrderAmounts(order);
                  const latestTimelineEvent = order.timeline.length > 0
                    ? order.timeline[order.timeline.length - 1]
                    : null;
                  const latestTimelineText = formatTimelineEventSummary(latestTimelineEvent);
                  const latestTimelineDate = latestTimelineEvent?.date
                    ? moment(latestTimelineEvent.date).format("DD/MM/YY HH:mm")
                    : "";
                  // מודול 1: צביעת שורה לפי מצב תשלום/תאריך יעד (ר' resolveRowTone ב-dashboardOrders.js)
                  const rowToneClass = ROW_TONE_CLASSNAMES[order.rowTone] || "";
                  return (
                    <React.Fragment key={order.rowId}>
                      <TableRow
                        className={`orders-table-data-row group cursor-pointer transition-none md:transition-colors ${
                          rowToneClass || "hover:bg-transparent md:hover:bg-slate-50/70"
                        }`}
                        onClick={() => setExpandedRowId(isExpanded ? null : order.rowId)}
                      >
                        <TableCell className="text-center px-1 py-2">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                onClick={(event) => event.stopPropagation()}
                                disabled={isError}
                                className="mx-auto flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 opacity-100 transition-all hover:bg-slate-100 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
                              >
                                <MoreHorizontal className="w-4 h-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <OrderActionsMenu
                              order={order}
                              align="start"
                              className="w-52"
                              isBusy={isBusy}
                              isCancelled={isCancelled}
                              isError={isError}
                              canResendWhatsapp={!!onResendWhatsapp}
                              onResendWhatsapp={() => setResendConfirmOrder(order)}
                              onCopyLink={() => handleCopyLink(order)}
                              onOpenOrder={() => order.publicOrderUrl && window.open(order.publicOrderUrl, "_blank", "noopener,noreferrer")}
                              canAssign={canViewOthers && employees.length > 0}
                              onAssign={() => openAssignDialog(order)}
                              canCompletePayment={isCompletablePaymentStatus(order) && !!onCompletePartialPayment}
                              onCompletePayment={() => openPartialPayDialog(order)}
                              canGenerateInvoices={canGenerateInvoices}
                              invoiceDocs={getOrderInvoiceDocs(order)}
                              onViewDoc={(doc) => doc.url && window.open(doc.url, "_blank", "noopener,noreferrer")}
                              onResendInvoiceDoc={(doc) => {
                                setResendInvoiceOrder(order);
                                setResendInvoiceDocId(doc.docId ?? null);
                                setResendInvoiceMethod("email");
                              }}
                              onGenerateInvoice={() => openInvoiceDialog(order)}
                              formatInvoiceDocLabel={formatInvoiceDocLabel}
                              canDelete={!!onDeleteOrder}
                              onDelete={() => setDeleteOrderState(order)}
                            />
                          </DropdownMenu>
                        </TableCell>
                        <TableCell className="overflow-hidden whitespace-nowrap px-1 py-2 text-xs text-slate-500">
                          {order.sentDate ? moment(order.sentDate).format("DD/MM") : "—"}
                        </TableCell>
                        <TableCell className={`max-w-[8.5rem] overflow-hidden px-2 py-2 text-xs font-medium text-slate-700 md:max-w-none ${
                          rowToneClass ? rowToneClass.split(" ")[0] : "bg-white md:group-hover:bg-slate-50"
                        }`}>
                          <span className="block truncate md:hidden">{formatShortName(order.customerName) || "—"}</span>
                          <span className="hidden truncate md:block">{order.customerName || "—"}</span>
                        </TableCell>
                        <TableCell className="overflow-hidden text-right whitespace-nowrap px-1 py-2">
                          {renderAmountCell(amounts)}
                        </TableCell>
                        {!isMobile && (
                          <TableCell className="text-right whitespace-nowrap px-1 py-2">
                            {renderRemainingAmountCell(order, amounts)}
                          </TableCell>
                        )}
                        {!isMobile && showProfitColumn && (
                          <TableCell className="text-right whitespace-nowrap px-1 py-2">
                            {isPaidDisplayStatus(order.displayStatus) ? (
                              <div>
                                <div className="text-xs font-semibold text-emerald-700">
                                  ₪{(order.profitAmount ?? 0).toLocaleString("he-IL")}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {order.profitPercent != null ? `${order.profitPercent}%` : "—"}
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </TableCell>
                        )}
                        {!isMobile && <TableCell className="overflow-hidden px-2 py-2 text-right">
                          <div className="flex items-center justify-start gap-1">
                            <Badge
                              variant="outline"
                              className={`inline-flex max-w-full truncate text-[10px] border-0 font-medium px-1.5 ${order.statusCfg.className}`}
                            >
                              <span className="truncate">{isZeroUnpaidOrder(order) ? "להשלמת פרטים" : order.statusCfg.label}</span>
                            </Badge>
                            {canGenerateInvoices && renderInvoiceIndicator(order, { compact: true })}
                          </div>
                        </TableCell>}
                        {!isMobile && (
                          <TableCell className="px-2 py-2">
                            <div className="flex justify-center">
                              <FulfillmentStatusIcon
                                status={order.planStatus}
                                tooltip={order.planStatus === "yes" ? order.planName : ""}
                              />
                            </div>
                          </TableCell>
                        )}
                        {!isMobile && (
                          <TableCell className="px-2 py-2">
                            <div className="flex justify-center">
                              <FulfillmentStatusIcon
                                status={order.shippingStatus}
                                tooltip={order.shippingStatus === "yes" && order.deliveryNumber && order.deliveryNumber !== "—" ? order.deliveryNumber : ""}
                              />
                            </div>
                          </TableCell>
                        )}
                        <TableCell className="truncate overflow-hidden px-1 py-2 text-right text-xs font-medium text-slate-700">
                          {formatCreatorFirstName(order.creatorName)}
                        </TableCell>
                        {!isMobile && <TableCell className="text-left px-1 py-2">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              setExpandedRowId(isExpanded ? null : order.rowId);
                            }}
                            className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-100"
                            aria-label={isExpanded ? "סגור פרטים" : "פתח פרטים"}
                          >
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </TableCell>}
                      </TableRow>

                      {isExpanded && (
                        <TableRow className="bg-slate-50/60 hover:bg-slate-50/60">
                          <TableCell colSpan={isMobile ? 5 : (showProfitColumn ? 11 : 10)} className="p-0">
                            <AnimatePresence initial={false}>
                              <motion.div
                                initial={{ opacity: 0, height: 0, y: -4, scale: 0.985 }}
                                animate={{ opacity: 1, height: "auto", y: 0, scale: 1 }}
                                exit={{ opacity: 0, height: 0, y: -4, scale: 0.985 }}
                                transition={{ duration: 0.22, ease: "easeOut" }}
                                className="overflow-hidden"
                              >
                                <div className="box-border w-full min-w-0 max-w-full p-2 md:p-4">
                                <div className="rounded-2xl border border-slate-200/80 bg-white p-2.5 md:p-4 space-y-3 w-full box-border" dir="rtl">
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="text-right">
                                      <p className="text-sm font-semibold text-slate-800">{order.customerName || "ללא שם"}</p>
                                      <div className="mt-1 flex flex-wrap items-center justify-end gap-2 text-xs text-slate-400">
                                        <span>{order.orderNumber}</span>
                                        <span>•</span>
                                        <span>{order.sentDate ? moment(order.sentDate).format("DD/MM/YYYY HH:mm") : "—"}</span>
                                      </div>
                                    </div>
                                    <div className="hidden md:flex items-center justify-end">
                                      <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            onClick={(event) => event.stopPropagation()}
                                            className="h-9 gap-1.5"
                                          >
                                            <MoreHorizontal className="h-4 w-4" />
                                            פעולות נוספות
                                          </Button>
                                        </DropdownMenuTrigger>
                                        <OrderActionsMenu
                                          order={order}
                                          align="end"
                                          className="w-56"
                                          isBusy={isBusy}
                                          isCancelled={isCancelled}
                                          isError={isError}
                                          canResendWhatsapp={!!onResendWhatsapp}
                                          onResendWhatsapp={() => setResendConfirmOrder(order)}
                                          onCopyLink={() => handleCopyLink(order)}
                                          onOpenOrder={() => order.publicOrderUrl && window.open(order.publicOrderUrl, "_blank", "noopener,noreferrer")}
                                          canAssign={canViewOthers && employees.length > 0}
                                          onAssign={() => openAssignDialog(order)}
                                          canCompletePayment={isCompletablePaymentStatus(order) && !!onCompletePartialPayment}
                                          onCompletePayment={() => openPartialPayDialog(order)}
                                          canGenerateInvoices={canGenerateInvoices}
                                          invoiceDocs={getOrderInvoiceDocs(order)}
                                          onViewDoc={(doc) => doc.url && window.open(doc.url, "_blank", "noopener,noreferrer")}
                                          onResendInvoiceDoc={(doc) => {
                                            setResendInvoiceOrder(order);
                                            setResendInvoiceDocId(doc.docId ?? null);
                                            setResendInvoiceMethod("email");
                                          }}
                                          onGenerateInvoice={() => openInvoiceDialog(order)}
                                          formatInvoiceDocLabel={formatInvoiceDocLabel}
                                          canDelete={!!onDeleteOrder}
                                          onDelete={() => setDeleteOrderState(order)}
                                        />
                                      </DropdownMenu>
                                    </div>
                                  </div>

                                  {isError && (
                                    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-right text-sm text-red-700">
                                      ההזמנה נמצאת בסטטוס שגיאה. לא ניתן לבצע פעולות נוספות על הרשומה הזו, ויש ליצור רשומה חדשה.
                                    </div>
                                  )}

                                  {isCancelled && (
                                    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-right text-sm text-red-700">
                                      ההזמנה בוטלה. קישור התשלום נשאר ברשומה לצורכי מעקב, אבל לא ניתן לשלוח אותו שוב בוואטסאפ.
                                    </div>
                                  )}

                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-3 w-full items-start">
                                    {isMobile ? (
                                      <div className="space-y-2 w-full min-w-0">
                                        <div className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2.5">
                                          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                                            <UserRound className="w-3.5 h-3.5 text-slate-400" />
                                            פרטי לקוח ותשלום
                                          </div>
                                          <OrderCustomerDetails
                                            order={order}
                                            editingDueDateRowId={editingDueDateRowId}
                                            dueDateDraft={dueDateDraft}
                                            setDueDateDraft={setDueDateDraft}
                                            onOpenDueDateEditor={openDueDateEditor}
                                            onCloseDueDateEditor={closeDueDateEditor}
                                            onSaveDueDate={handleSaveDueDate}
                                            busyAction={busyAction}
                                            canEditDueDate={!!onUpdateDeposit}
                                            minDueDate={minDueDate}
                                          />
                                        </div>
                                        <div className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2.5">
                                          <div className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                                            <span className="inline-flex items-center gap-1.5">
                                              <Package className="w-3.5 h-3.5 text-slate-400" />
                                              מוצרים
                                            </span>
                                            <span className="text-xs font-bold text-slate-800">
                                              סה"כ: {order.totalAmount.toLocaleString("he-IL")} ש"ח
                                            </span>
                                          </div>
                                          <OrderProductsList order={order} />
                                        </div>
                                      </div>
                                    ) : (
                                      <Accordion type="multiple" className="space-y-2 md:space-y-3 w-full min-w-0">
                                        <AccordionItem value={`${order.rowId}-customer`} className="w-full min-h-[56px] md:min-h-[72px] rounded-xl md:rounded-2xl border border-slate-200 bg-slate-50/70 px-2.5 md:px-3 border-b-0 overflow-hidden">
                                          <AccordionTrigger className="min-h-[56px] md:min-h-[72px] py-0 text-right hover:no-underline">
                                            <span className="flex w-full min-w-0 items-center justify-between gap-2 md:gap-3">
                                              <span className="inline-flex items-center gap-1.5 md:gap-2 text-xs md:text-sm font-semibold text-slate-700 shrink-0">
                                                <UserRound className="w-3.5 h-3.5 md:w-4 md:h-4 text-slate-400" />
                                                פרטי לקוח ותשלום
                                              </span>
                                              <span className="min-w-0 flex-1" />
                                            </span>
                                          </AccordionTrigger>
                                          <AccordionContent className="pb-2 md:pb-3 pt-1">
                                            <OrderCustomerDetails
                                              order={order}
                                              editingDueDateRowId={editingDueDateRowId}
                                              dueDateDraft={dueDateDraft}
                                              setDueDateDraft={setDueDateDraft}
                                              onOpenDueDateEditor={openDueDateEditor}
                                              onCloseDueDateEditor={closeDueDateEditor}
                                              onSaveDueDate={handleSaveDueDate}
                                              busyAction={busyAction}
                                              canEditDueDate={!!onUpdateDeposit}
                                              minDueDate={minDueDate}
                                            />
                                          </AccordionContent>
                                        </AccordionItem>

                                        <AccordionItem value={`${order.rowId}-products`} className="w-full min-h-[56px] md:min-h-[72px] rounded-xl md:rounded-2xl border border-slate-200 bg-slate-50/70 px-2.5 md:px-3 border-b-0 overflow-hidden">
                                          <AccordionTrigger className="min-h-[56px] md:min-h-[72px] py-0 text-right hover:no-underline">
                                            <span className="flex w-full min-w-0 items-center justify-between gap-2 text-xs md:text-sm font-semibold text-slate-700">
                                              <span className="inline-flex items-center gap-1.5 md:gap-2 text-xs md:text-sm font-semibold text-slate-700 shrink-0">
                                                <Package className="w-3.5 h-3.5 md:w-4 md:h-4 text-slate-400" />
                                                מוצרים
                                              </span>
                                              <span className="truncate text-xs md:text-sm font-bold text-slate-800 text-right">
                                                סה"כ: {order.totalAmount.toLocaleString("he-IL")} ש"ח
                                              </span>
                                            </span>
                                          </AccordionTrigger>
                                          <AccordionContent className="pb-3 pt-1">
                                            <OrderProductsList order={order} />
                                          </AccordionContent>
                                        </AccordionItem>
                                      </Accordion>
                                    )}

                                    <Accordion type="multiple" className="space-y-2 md:space-y-3 w-full min-w-0">
                                      <AccordionItem value={`${order.rowId}-timeline`} className="w-full min-h-[56px] md:min-h-[72px] rounded-xl md:rounded-2xl border border-slate-200 bg-slate-50/70 px-2.5 md:px-3 border-b-0 overflow-hidden">
                                        <AccordionTrigger className="min-h-[56px] md:min-h-[72px] py-0 text-right hover:no-underline">
                                          <span className="flex w-full min-w-0 items-center justify-between gap-2 md:gap-3">
                                            <span className="inline-flex items-center gap-1.5 md:gap-2 text-xs md:text-sm font-semibold text-slate-700 shrink-0">
                                              <Workflow className="w-3.5 h-3.5 md:w-4 md:h-4 text-slate-400" />
                                              פעולות אחרונות
                                              {order.whatsappDeliveryStatus === "success" ? (
                                                <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" title="וואטסאפ נשלח" />
                                              ) : order.whatsappDeliveryStatus === "requested" ? (
                                                <RefreshCw className="w-3 h-3 text-sky-500" title="וואטסאפ ממתין" />
                                              ) : order.whatsappDeliveryStatus === "failed" ? (
                                                <CircleAlert className="w-3 h-3 text-red-500" title="וואטסאפ נכשל" />
                                              ) : null}
                                            </span>
                                            <span className="min-w-0 flex-1 text-right">
                                              {latestTimelineDate && (
                                                <span className="block truncate text-[10px] text-slate-400 leading-4">
                                                  {latestTimelineDate}
                                                </span>
                                              )}
                                              <span className="block whitespace-normal break-words text-[11px] leading-snug text-slate-600 md:truncate md:whitespace-nowrap md:text-xs">
                                                {latestTimelineText}
                                              </span>
                                            </span>
                                          </span>
                                        </AccordionTrigger>
                                        <AccordionContent className="pb-2 md:pb-3 pt-1">
                                          {order.timeline.length > 0 ? (
                                            <div className="space-y-2">
                                              {order.timeline.map((event, index) => {
                                                const action = event.action || event.type || "event";
                                                return (
                                                  <div key={`${order.rowId}-timeline-${index}`} className="flex items-start gap-2">
                                                    <div className="flex flex-col items-center shrink-0">
                                                      <div className={`h-2 w-2 rounded-full ${timelineDotClass(action)}`} />
                                                      {index < order.timeline.length - 1 && (
                                                        <div className="w-px min-h-[24px] bg-slate-200" />
                                                      )}
                                                    </div>
                                                    <div className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 md:px-3 md:py-2 text-right">
                                                      <div className="mb-0.5 flex items-center justify-between gap-2">
                                                        <span className="text-[10px] text-slate-400">
                                                          {event.date ? moment(event.date).format("DD/MM/YY HH:mm") : "—"}
                                                        </span>
                                                        <Badge variant="outline" className="text-[10px] border-slate-200 text-slate-500">
                                                          {event.actorType === "employee" && event.by
                                                            ? `${getActorBadgeText(event)} · ${event.by}`
                                                            : getActorBadgeText(event)}
                                                        </Badge>
                                                      </div>
                                                      <p className="text-xs md:text-sm text-slate-700">
                                                        {formatTimelineEventSummary(event)}
                                                      </p>
                                                      {action === "created" && event.detail && (
                                                        <p className="mt-0.5 text-[10px] md:text-xs text-slate-400">{event.detail}</p>
                                                      )}
                                                    </div>
                                                  </div>
                                                );
                                              })}
                                            </div>
                                          ) : (
                                            <p className="text-xs text-slate-400 text-right">אין פעולות להצגה עבור הזמנה זו</p>
                                          )}
                                        </AccordionContent>
                                      </AccordionItem>

                                      <AccordionItem value={`${order.rowId}-add-note`} className="w-full min-h-[56px] md:min-h-[72px] rounded-xl md:rounded-2xl border border-slate-200 bg-slate-50/70 px-2.5 md:px-3 border-b-0 overflow-hidden">
                                        <AccordionTrigger className="min-h-[56px] md:min-h-[72px] py-0 text-right hover:no-underline">
                                          <span className="flex w-full min-w-0 items-center justify-between gap-2 md:gap-3">
                                            <span className="inline-flex items-center gap-1.5 md:gap-2 text-xs md:text-sm font-semibold text-slate-700 shrink-0">
                                              <MessageSquarePlus className="w-3.5 h-3.5 md:w-4 md:h-4 text-slate-400" />
                                              הוספת הערה
                                            </span>
                                            <span className="min-w-0 flex-1" />
                                          </span>
                                        </AccordionTrigger>
                                        <AccordionContent className="pb-2 md:pb-3 pt-1">
                                          <div className="space-y-2">
                                            <Textarea
                                              value={noteDrafts[order.rowId] || ""}
                                              onChange={(event) =>
                                                setNoteDrafts((prev) => ({ ...prev, [order.rowId]: event.target.value }))
                                              }
                                              placeholder="כתבי הערה שתתווסף לתרשים הזרימה..."
                                              className="min-h-[64px] md:min-h-[76px] resize-none border-slate-200 bg-white text-right text-sm"
                                              dir="rtl"
                                              disabled={!onAddNote || isBusy || isError}
                                            />
                                            <div className="flex items-center justify-end">
                                              <Button
                                                type="button"
                                                size="sm"
                                                onClick={(event) => {
                                                  event.stopPropagation();
                                                  handleSaveNote(order);
                                                }}
                                                disabled={!String(noteDrafts[order.rowId] || "").trim() || !onAddNote || isBusy || isError}
                                                className="bg-slate-900 hover:bg-slate-800 text-white"
                                              >
                                                שמירת הערה
                                              </Button>
                                            </div>
                                          </div>
                                        </AccordionContent>
                                      </AccordionItem>
                                    </Accordion>
                                  </div>
                                </div>
                                </div>
                              </motion.div>
                            </AnimatePresence>
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  );
                })}
              </TableBody>
            </Table>

          <div className="px-3 py-3 md:px-6 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2" dir="rtl">
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPage((current) => Math.min(current + 1, totalPages))}
                disabled={page === totalPages}
                className="gap-1 text-xs text-slate-600 h-8"
              >
                <ChevronRight className="w-4 h-4" />
                הבא
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPage((current) => Math.max(current - 1, 1))}
                disabled={page === 1}
                className="gap-1 text-xs text-slate-600 h-8"
              >
                הקודם
                <ChevronLeft className="w-4 h-4" />
              </Button>
            </div>
            <form
              className="flex items-center gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                jumpToPage();
              }}
            >
              <span className="text-xs text-slate-400">עמוד</span>
              <Input
                type="number"
                min={1}
                max={totalPages}
                inputMode="numeric"
                value={pageDraft}
                onChange={(event) => setPageDraft(event.target.value)}
                className="h-8 w-14 px-1 text-center text-xs"
                aria-label="מספר עמוד"
              />
              <span className="text-xs text-slate-400">מתוך {totalPages}</span>
              <Button type="submit" variant="outline" size="sm" className="h-8 text-xs">
                עבור
              </Button>
            </form>
            {searchCapped && search.trim() && (
              <p className="text-[11px] text-slate-400">מוצגות 300 ההזמנות החדשות ביותר שתואמות לחיפוש</p>
            )}
            {onLoadOlderOrders && !search.trim() && page === totalPages && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={onLoadOlderOrders}
                disabled={isLoadingOlder || olderExhausted}
              >
                {olderExhausted ? "אין הזמנות ישנות נוספות" : isLoadingOlder ? "טוען..." : "טען הזמנות ישנות יותר"}
              </Button>
            )}
          </div>
        </>
      )}

      <Dialog
        open={Boolean(resendConfirmOrder)}
        onOpenChange={(open) => !open && busyAction.type !== "resend" && setResendConfirmOrder(null)}
      >
        <DialogContent dir="rtl" className={TOP_DIALOG_CONTENT_CLASSNAME}>
          <DialogHeader className="text-right">
            <DialogTitle className="text-right">שליחה חוזרת לוואטסאפ</DialogTitle>
            <DialogDescription className="text-right leading-relaxed">
              האם לשלוח שוב הודעת וואטסאפ עם פרטי ההזמנה והקישור ללקוח/ה?
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 text-right">
            <p className="mb-1 text-xs text-slate-500">ההודעה תישלח למספר הטלפון של הלקוח/ה</p>
            <p className="font-mono text-base tabular-nums" dir="ltr">
              {resendConfirmOrder?.customerPhone || "—"}
            </p>
          </div>
          <p className="text-xs text-slate-500 text-right">
            לאחר האישור תתווסף רשומה לתרשים הזרימה.
          </p>
          <DialogFooter className="sm:justify-start sm:space-x-0 gap-2">
            <Button
              type="button"
              className="bg-[#30D46B] text-black hover:bg-[#28b85f] font-medium"
              onClick={handleConfirmResendWhatsapp}
              disabled={busyAction.type === "resend" || !onResendWhatsapp}
            >
              {busyAction.type === "resend" ? (
                <span className="text-black">שולח...</span>
              ) : (
                "אישור שליחה"
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setResendConfirmOrder(null)}
              disabled={busyAction.type === "resend"}
            >
              ביטול
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteOrderState)} onOpenChange={(open) => !open && setDeleteOrderState(null)}>
        <DialogContent dir="rtl" className={TOP_DIALOG_CONTENT_CLASSNAME}>
          <DialogHeader className="text-right">
            <DialogTitle className="text-right">ביטול הזמנה</DialogTitle>
            <DialogDescription className="text-right">
              ביטול ההזמנה יעדכן את הסטטוס ל״בוטל״, ישאיר את הרשומה בלוח הבקרה, ויחסום שליחה חוזרת של הקישור לוואטסאפ.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 text-right">
            לאחר האישור ההזמנה של {deleteOrderState?.customerName || "הלקוח/ה"} תסומן כ״בוטלה״ והקישור לא יהיה זמין יותר לשליחה חוזרת בוואטסאפ.
          </div>
          <DialogFooter className="sm:justify-start sm:space-x-0 gap-2">
            <Button
              type="button"
              className="bg-red-600 hover:bg-red-700 text-white"
              onClick={handleConfirmDelete}
              disabled={busyAction.type === "delete"}
            >
              כן, לבטל את ההזמנה
            </Button>
            <Button type="button" variant="ghost" onClick={() => setDeleteOrderState(null)}>
              ביטול
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(assignOrderState)}
        onOpenChange={(open) => {
          if (!open && busyAction.type !== "assign") {
            setAssignOrderState(null);
            setPendingAssignEmployeeId("");
          }
        }}
      >
        <DialogContent dir="rtl" className={TOP_DIALOG_CONTENT_CLASSNAME}>
          <DialogHeader className="text-right">
            <DialogTitle className="text-right">שינוי שיוך הזמנה</DialogTitle>
            <DialogDescription className="text-right">
              בחר/י את העובד/ת שאליו/ה תשויך ההזמנה של {assignOrderState?.customerName || "הלקוח/ה"}.
              השינוי יתועד בפעולות אחרונות.
            </DialogDescription>
          </DialogHeader>
          <EmployeeAssignField
            employees={employees}
            value={pendingAssignEmployeeId}
            onChange={setPendingAssignEmployeeId}
            disabled={busyAction.type === "assign"}
            label="שיוך לעובד/ת"
          />
          <DialogFooter className="sm:justify-start sm:space-x-0 gap-2">
            <Button
              type="button"
              className="bg-slate-900 hover:bg-slate-800 text-white"
              onClick={handleConfirmAssign}
              disabled={busyAction.type === "assign" || !pendingAssignEmployeeId}
            >
              שמירת שיוך
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setAssignOrderState(null);
                setPendingAssignEmployeeId("");
              }}
              disabled={busyAction.type === "assign"}
            >
              ביטול
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(partialPayOrder)}
        onOpenChange={(open) => {
          if (!open && busyAction.type !== "partialPay") {
            setPartialPayOrder(null);
            setPartialPayError("");
          }
        }}
      >
        <DialogContent dir="rtl" className={`${TOP_DIALOG_CONTENT_CLASSNAME} gap-1.5 p-3`}>
          <DialogHeader className="space-y-0 pr-6 text-right">
            <div className="flex items-center justify-between gap-2">
              <DialogTitle className="text-right text-sm">השלמת תשלום</DialogTitle>
              <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900">
                יתרה ₪{partialPayOrder ? resolveRemainingBalance(partialPayOrder).toLocaleString("he-IL") : 0}
              </span>
            </div>
            <DialogDescription className="truncate text-right text-xs font-medium text-slate-700">
              {partialPayOrder?.customerName || ""} · #{partialPayOrder?.orderNumber || ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            {partialPayOrder?.displayStatus === "awaiting_deposit" && (
              <p className="text-right text-[11px] leading-snug text-amber-800">
                יתרת מקדמה ₪{resolveCompletePaymentDefault(partialPayOrder).toLocaleString("he-IL")}. השלמת המקדמה שולחת ללקוח/ה קישור להשלמת פרטים.
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-0.5 block text-right text-[11px] font-medium text-slate-700">סכום ששולם</label>
                <Input
                  type="number"
                  min="0"
                  max={partialPayOrder ? resolveRemainingBalance(partialPayOrder) : 0}
                  step="0.01"
                  value={partialPayAmount}
                  onChange={(e) => { setPartialPayAmount(e.target.value); setPartialPayError(""); }}
                  disabled={busyAction.type === "partialPay"}
                  className="h-8 text-right"
                  placeholder="₪"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-right text-[11px] font-medium text-slate-700">אופן תשלום</label>
                <select
                  value={partialPayMethod}
                  onChange={(e) => { setPartialPayMethod(e.target.value); setPartialPayError(""); }}
                  disabled={busyAction.type === "partialPay"}
                  className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-right text-sm text-slate-800"
                >
                  <option value="">בחירה</option>
                  {PAYMENT_METHOD_OPTIONS.map((method) => (
                    <option key={method} value={method}>{method}</option>
                  ))}
                </select>
              </div>
            </div>

            <Input
              value={partialPayNotes}
              onChange={(e) => setPartialPayNotes(e.target.value)}
              disabled={busyAction.type === "partialPay"}
              className="h-8 text-right"
              placeholder="הערות (אופציונלי)"
            />

{partialPayError && (
              <p className="text-right text-xs text-red-600">{partialPayError}</p>
            )}
          </div>

          <DialogFooter className="flex-row gap-2 sm:space-x-0">
            <Button
              type="button"
              className="h-8 flex-1 bg-slate-900 text-white hover:bg-slate-800"
              onClick={handleConfirmPartialPay}
              disabled={busyAction.type === "partialPay"}
            >
              {busyAction.type === "partialPay" ? "שומר..." : "אישור"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-8 flex-1"
              onClick={() => { setPartialPayOrder(null); setPartialPayError(""); }}
              disabled={busyAction.type === "partialPay"}
            >
              ביטול
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* אחרי תשלום מלא: שליחת הזמנה / חיבור לתוכנית */}
      <Dialog
        open={Boolean(postPayState)}
        onOpenChange={(open) => {
          if (!open && !isSavingPostPay) setPostPayState(null);
        }}
      >
        <DialogContent
          dir="rtl"
          className="top-4 left-[50%] flex max-h-[calc(100dvh-2rem)] max-w-md translate-x-[-50%] translate-y-0 flex-col gap-0 overflow-hidden p-0 sm:top-6"
        >
          <DialogHeader className="shrink-0 space-y-1 border-b border-slate-100 p-4 pr-10 text-right">
            <DialogTitle className="text-right text-base">ההזמנה שולמה במלואה</DialogTitle>
            <DialogDescription className="text-right text-sm font-medium text-slate-700">
              {postPayState?.customerName || ""} · הזמנה #{postPayState?.orderNumber || ""}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
            {postPayState?.canShip && (
              postPayState.shipped ? (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-right text-xs text-emerald-700">ההזמנה כבר נשלחה ולא תישלח שוב.</p>
              ) : (
                <label className="flex min-h-[52px] cursor-pointer items-center gap-3 rounded-lg border border-slate-200 p-3">
                  <Checkbox checked={postPayShip} onCheckedChange={(v) => setPostPayShip(v === true)} disabled={isSavingPostPay} className="h-5 w-5" />
                  <span className="text-right text-sm font-medium text-slate-900">לשלוח את ההזמנה ללקוח/ה</span>
                </label>
              )
            )}

            {postPayState?.canConnect && (
              postPayState.connected ? (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-right text-xs text-emerald-700">הלקוח/ה כבר מחובר/ת לתוכנית ולא יחובר/ת שוב.</p>
              ) : (
                <div className="space-y-1">
                  <label className="flex min-h-[52px] cursor-pointer items-center gap-3 rounded-lg border border-slate-200 p-3">
                    <Checkbox checked={postPayProgram} onCheckedChange={(v) => setPostPayProgram(v === true)} disabled={isSavingPostPay} className="h-5 w-5" />
                    <span className="text-right text-sm font-medium text-slate-900">לחבר את הלקוח/ה לתוכנית</span>
                  </label>
                  {!postPayState.hasAccount && postPayProgram && (
                    <p className="text-right text-[11px] leading-snug text-amber-800">אין ללקוח/ה חשבון. יישלח אליה קישור הרשמה בוואטסאפ.</p>
                  )}
                </div>
              )
            )}

            <p className="text-right text-[11px] leading-snug text-slate-500">
              {(postPayState?.canShip && !postPayState.shipped && postPayShip) || (postPayState?.canConnect && !postPayState.connected && postPayProgram)
                ? "לאחר האישור יישלח ללקוח/ה קישור בוואטסאפ להשלמת פרטים. השליחה והחיבור יתבצעו אוטומטית כשתשלים/י אותם."
                : "לא נבחר דבר: לא יישלח קישור ולא יתבצעו שליחה או חיבור."}
            </p>

            {postPayError && <p className="text-right text-xs font-medium text-red-600">{postPayError}</p>}
          </div>

          <DialogFooter className="shrink-0 flex-row gap-2 border-t border-slate-100 p-4 sm:space-x-0">
            <Button type="button" className="h-10 flex-1 bg-slate-900 text-white hover:bg-slate-800" onClick={handleConfirmPostPay} disabled={isSavingPostPay}>
              {isSavingPostPay ? "שומר..." : "אישור"}
            </Button>
            <Button type="button" variant="outline" className="h-10 flex-1" onClick={() => setPostPayState(null)} disabled={isSavingPostPay}>
              לא עכשיו
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Unpaid order warning before invoice generation */}
      <Dialog
        open={Boolean(invoiceUnpaidWarningOrder)}
        onOpenChange={(open) => !open && setInvoiceUnpaidWarningOrder(null)}
      >
        <DialogContent dir="rtl" className={TOP_DIALOG_CONTENT_CLASSNAME}>
          <DialogHeader className="text-right">
            <DialogTitle className="text-right">הזמנה שטרם שולמה</DialogTitle>
            <DialogDescription className="text-right leading-relaxed">
              ההזמנה של {invoiceUnpaidWarningOrder?.customerName || "הלקוח/ה"} נמצאת בסטטוס{" "}
              <span className="font-semibold text-slate-900">
                {STATUS_CONFIG[invoiceUnpaidWarningOrder?.displayStatus]?.label || invoiceUnpaidWarningOrder?.displayStatus || "לא ידוע"}
              </span>
              {" "}ולא בסטטוס שולם.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 text-right">
            הפקת חשבונית להזמנה שלא שולמה עלולה ליצור אי-התאמה בין החיוב לבין סטטוס ההזמנה. האם להמשיך?
          </div>
          <DialogFooter className="sm:justify-start sm:space-x-0 gap-2">
            <Button
              type="button"
              className="bg-amber-600 hover:bg-amber-700 text-white"
              onClick={handleConfirmUnpaidInvoice}
            >
              המשך להפקת חשבונית
            </Button>
            <Button type="button" variant="ghost" onClick={() => setInvoiceUnpaidWarningOrder(null)}>
              ביטול
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Generate Invoice Dialog */}
      <Dialog
        open={Boolean(invoiceOrder)}
        onOpenChange={(open) => !open && busyAction.type !== "invoice" && setInvoiceOrder(null)}
      >
        <DialogContent dir="rtl" className={TOP_DIALOG_CONTENT_CLASSNAME}>
          <DialogHeader className="text-right">
            <DialogTitle className="text-right">הפקת חשבונית</DialogTitle>
            <DialogDescription className="text-right leading-relaxed">
              הפקת חשבונית עבור ההזמנה של {invoiceOrder?.customerName || "הלקוח/ה"}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="flex items-center gap-3 cursor-pointer rounded-xl border border-slate-200 px-4 py-3 hover:bg-slate-50 transition-colors" dir="rtl">
              <div className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all shrink-0 ${
                invoiceSendByEmail ? "bg-slate-900 border-slate-900" : "border-slate-300"
              }`}>
                {invoiceSendByEmail && <div className="w-2.5 h-2.5 bg-white rounded-sm" />}
              </div>
              <Mail className="w-4 h-4 text-slate-500" />
              <span className="text-sm text-slate-700">שליחה במייל</span>
              <input
                type="checkbox"
                className="sr-only"
                checked={invoiceSendByEmail}
                onChange={(e) => setInvoiceSendByEmail(e.target.checked)}
              />
            </label>
            <label className="flex items-center gap-3 cursor-pointer rounded-xl border border-slate-200 px-4 py-3 hover:bg-slate-50 transition-colors" dir="rtl">
              <div className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all shrink-0 ${
                invoiceSendBySMS ? "bg-slate-900 border-slate-900" : "border-slate-300"
              }`}>
                {invoiceSendBySMS && <div className="w-2.5 h-2.5 bg-white rounded-sm" />}
              </div>
              <Smartphone className="w-4 h-4 text-slate-500" />
              <span className="text-sm text-slate-700">שליחה ב-SMS</span>
              <input
                type="checkbox"
                className="sr-only"
                checked={invoiceSendBySMS}
                onChange={(e) => setInvoiceSendBySMS(e.target.checked)}
              />
            </label>
          </div>
          <DialogFooter className="sm:justify-start sm:space-x-0 gap-2">
            <Button
              type="button"
              className="bg-slate-900 hover:bg-slate-800 text-white"
              onClick={() => handleConfirmGenerateInvoice(false)}
              disabled={busyAction.type === "invoice"}
            >
              {busyAction.type === "invoice" ? "מפיק..." : "הפקת חשבונית"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setInvoiceOrder(null)} disabled={busyAction.type === "invoice"}>
              ביטול
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Duplicate Invoice Warning Dialog */}
      <Dialog
        open={Boolean(invoiceDuplicateOrder)}
        onOpenChange={(open) => !open && busyAction.type !== "invoice" && setInvoiceDuplicateOrder(null)}
      >
        <DialogContent dir="rtl" className={TOP_DIALOG_CONTENT_CLASSNAME}>
          <DialogHeader className="text-right">
            <DialogTitle className="text-right">חשבונית קיימת</DialogTitle>
            <DialogDescription className="text-right leading-relaxed">
              כבר קיימת חשבונית עבור ההזמנה של {invoiceDuplicateOrder?.customerName || "הלקוח/ה"}.
              האם להפיק חשבונית נוספת?
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 text-right">
            שימי לב: הפקת חשבונית נוספת תיצור מסמך חדש מבלי לבטל את הקיים. ודאי שזו הפעולה הנכונה.
          </div>
          <div className="space-y-3">
            <label className="flex items-center gap-3 cursor-pointer rounded-xl border border-slate-200 px-4 py-3 hover:bg-slate-50 transition-colors" dir="rtl">
              <div className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all shrink-0 ${
                invoiceSendByEmail ? "bg-slate-900 border-slate-900" : "border-slate-300"
              }`}>
                {invoiceSendByEmail && <div className="w-2.5 h-2.5 bg-white rounded-sm" />}
              </div>
              <Mail className="w-4 h-4 text-slate-500" />
              <span className="text-sm text-slate-700">שליחה במייל</span>
              <input
                type="checkbox"
                className="sr-only"
                checked={invoiceSendByEmail}
                onChange={(e) => setInvoiceSendByEmail(e.target.checked)}
              />
            </label>
            <label className="flex items-center gap-3 cursor-pointer rounded-xl border border-slate-200 px-4 py-3 hover:bg-slate-50 transition-colors" dir="rtl">
              <div className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all shrink-0 ${
                invoiceSendBySMS ? "bg-slate-900 border-slate-900" : "border-slate-300"
              }`}>
                {invoiceSendBySMS && <div className="w-2.5 h-2.5 bg-white rounded-sm" />}
              </div>
              <Smartphone className="w-4 h-4 text-slate-500" />
              <span className="text-sm text-slate-700">שליחה ב-SMS</span>
              <input
                type="checkbox"
                className="sr-only"
                checked={invoiceSendBySMS}
                onChange={(e) => setInvoiceSendBySMS(e.target.checked)}
              />
            </label>
          </div>
          <DialogFooter className="sm:justify-start sm:space-x-0 gap-2">
            <Button
              type="button"
              className="bg-amber-600 hover:bg-amber-700 text-white"
              onClick={() => handleConfirmGenerateInvoice(true)}
              disabled={busyAction.type === "invoice"}
            >
              {busyAction.type === "invoice" ? "מפיק..." : "כן, להפיק חשבונית נוספת"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setInvoiceDuplicateOrder(null)} disabled={busyAction.type === "invoice"}>
              ביטול
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resend Invoice Dialog */}
      <Dialog
        open={Boolean(resendInvoiceOrder)}
        onOpenChange={(open) => {
          if (!open && busyAction.type !== "resendInvoice") {
            setResendInvoiceOrder(null);
            setResendInvoiceDocId(null);
          }
        }}
      >
        <DialogContent dir="rtl" className={TOP_DIALOG_CONTENT_CLASSNAME}>
          <DialogHeader className="text-right">
            <DialogTitle className="text-right">שליחה חוזרת של חשבונית</DialogTitle>
            <DialogDescription className="text-right leading-relaxed">
              {(() => {
                const docs = resendInvoiceOrder ? getOrderInvoiceDocs(resendInvoiceOrder) : [];
                const targetDoc = (resendInvoiceDocId != null
                  ? docs.find((d) => String(d.docId) === String(resendInvoiceDocId))
                  : null) || docs[docs.length - 1];
                const docLabel = targetDoc ? `(${formatInvoiceDocLabel(targetDoc)}) ` : "";
                return `בחרי את אמצעי המשלוח לשליחה חוזרת של החשבונית ${docLabel}עבור ${resendInvoiceOrder?.customerName || "הלקוח/ה"}.`;
              })()}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setResendInvoiceMethod("email")}
              className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-medium transition-all ${
                resendInvoiceMethod === "email"
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-400"
              }`}
            >
              <Mail className="w-4 h-4" />
              מייל
            </button>
            <button
              type="button"
              onClick={() => setResendInvoiceMethod("sms")}
              className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-medium transition-all ${
                resendInvoiceMethod === "sms"
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-400"
              }`}
            >
              <Smartphone className="w-4 h-4" />
              SMS
            </button>
          </div>
          <DialogFooter className="sm:justify-start sm:space-x-0 gap-2">
            <Button
              type="button"
              className="bg-slate-900 hover:bg-slate-800 text-white"
              onClick={handleConfirmResendInvoice}
              disabled={busyAction.type === "resendInvoice"}
            >
              {busyAction.type === "resendInvoice" ? "שולח..." : "שליחה חוזרת"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setResendInvoiceOrder(null)} disabled={busyAction.type === "resendInvoice"}>
              ביטול
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
