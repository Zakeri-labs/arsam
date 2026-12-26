'use client';

import { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Bell, Lock, Mail, Eye, EyeOff, LayoutDashboard, Plus, Search,
  Trash2, Edit3, Globe, Save, LogOut, Check, X, FileText, 
  Layers, Landmark, Briefcase, Calendar, AlertTriangle, ExternalLink, Menu,
  DollarSign, Languages, Users, Image as ImageIcon, Phone, MessageSquare, ChevronDown, Car, ShieldCheck, Settings, BarChart3, MessageCircle
} from 'lucide-react';
import { toast, Toaster } from 'sonner';
import QMSScreen from '@/components/qms-screen';
import type { Contact } from '@/lib/customer-cases';
import * as Tabs from '@radix-ui/react-tabs';
import { allowCaseExit } from '@/components/case-workspace';
import OfficeBoard from '@/components/office-board';
import CustomersScreen from '@/components/customers-screen';
import WhatsAppScreen from '@/components/whatsapp-screen';
import CarsScreen from '@/components/cars-screen';
import ReportsScreen from '@/components/reports-screen';
import AccessScreen from '@/components/access-screen';
import SettingsScreen from '@/components/settings-screen';
import CaseModal from '@/components/case-modal';
import BlacklistButton from '@/components/blacklist-button';
import NewRequestModal from '@/components/new-request-modal';
import { ConfirmDialogHost, confirmDialog } from '@/components/confirm-dialog';

// Categories list matching app/page.tsx
const categories = [
  'Company Setup Services',
  'Family & Business Visas',
  'Tourist Visa Extension Services',
  'License Renewal Services',
  'Car Rental Services',
  'Banking Services',
  'Tax Services',
  'General Government Services',
];

const categoryTranslations: Record<string, string> = {
  'Company Setup Services': 'ثبت شرکت',
  'Family & Business Visas': 'ویزای فامیلی و تجاری',
  'Tourist Visa Extension Services': 'تمدید ویزای توریستی',
  'License Renewal Services': 'تمدید لایسنس‌ها',
  'Car Rental Services': 'رنت خودرو',
  'Banking Services': 'خدمات بانکی',
  'Tax Services': 'امور مالیاتی',
  'General Government Services': 'خدمات دولتی',
};

interface Service {
  id: string;
  title: string;
  description: string;
  serviceFee?: string;
  governmentFees?: string;
  workingDays?: string;
  requirements?: string[];
  category?: string;
  imageUrl?: string; // Optional custom portrait image URL
}

interface ServicesDB {
  en: Service[];
  fa: Service[];
  ar: Service[];
  uaeServiceIds: string[];
  omanServiceIds: string[];
}

interface RequestFile {
  name: string;
  size: number;
  url?: string; // Web accessible download URL
}

interface ServiceRequest {
  caseFiles?: {name:string; url:string; origin:string; date:string; image:boolean}[];
  id: string;
  name: string;
  phone: string;
  description: string;
  serviceTitle: string;
  files: RequestFile[];
  createdAt: string;
  queueNumber?: number | null;
  source?: string;
  queueStatus?: string;
}

// The screen a user lands on after login: the received requests when they may see them,
// otherwise their first allowed section (e.g. the cars-only fleet manager lands on cars).
const defaultScreenFor = (allowedScreens: ('services' | 'requests' | 'qms' | 'customers' | 'cars')[]) =>
  allowedScreens.includes('requests') ? 'requests' : allowedScreens[0];

export default function AdminPage() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState<boolean>(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [currentUser, setCurrentUser] = useState<{
    email: string;
    name: string;
    role: 'superadmin' | 'cars_only' | 'staff';
    allowedScreens: ('services' | 'requests' | 'qms' | 'customers' | 'cars')[];
  } | null>(null);

  // PWA Install Prompt State
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const handleInstallPWA = () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then((choiceResult: any) => {
        if (choiceResult.outcome === 'accepted') {
          toast.success('اپلیکیشن آرسام با موفقیت اضافه شد');
        }
        setDeferredPrompt(null);
      });
    } else {
      toast.info('جهت نصب روی موبایل: در منوی مرورگر یا دکمه Share در آیفون، گزینه «Add to Home Screen» / «افزودن به صفحه اصلی» را انتخاب کنید.', { duration: 6000 });
    }
  };

  // Layout & Navigation State
  const [activeScreen, setActiveScreen] = useState<'services' | 'requests' | 'qms' | 'customers' | 'cars' | 'reports' | 'access' | 'settings' | 'whatsapp'>('services');
  const [carSubTab, setCarSubTab] = useState<'calendar' | 'fleet' | 'contracts' | 'accounting'>('contracts');
  const [isCarMenuOpen, setIsCarMenuOpen] = useState(true);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Restore screen & car subtab state from localStorage on page load (F5 refresh resilience)
  useEffect(() => {
    try {
      const savedScreen = localStorage.getItem('admin_active_screen');
      const savedCarSubTab = localStorage.getItem('admin_car_sub_tab_v2');
      if (savedScreen && ['services', 'requests', 'qms', 'customers', 'cars', 'reports', 'access', 'settings', 'whatsapp'].includes(savedScreen)) {
        setActiveScreen(savedScreen as any);
      }
      if (savedCarSubTab && ['calendar', 'fleet', 'contracts', 'accounting'].includes(savedCarSubTab)) {
        setCarSubTab(savedCarSubTab as any);
      }
    } catch (e) {}
  }, []);

  const changeActiveScreen = (screen: 'services' | 'requests' | 'qms' | 'customers' | 'cars' | 'reports' | 'access' | 'settings' | 'whatsapp') => {
    if(!allowCaseExit())return false;
    setChatTarget(undefined);
    setActiveScreen(screen);
    setIsMobileMenuOpen(false);
    window.scrollTo({ top: 0 });
    try {
      localStorage.setItem('admin_active_screen', screen);
    } catch (e) {}
    return true;
  };

  const changeCarSubTab = (tab: 'calendar' | 'fleet' | 'contracts' | 'accounting') => {
    setCarSubTab(tab);
    setIsMobileMenuOpen(false);
    window.scrollTo({ top: 0 });
    try {
      localStorage.setItem('admin_car_sub_tab_v2', tab);
    } catch (e) {}
  };

  // Dashboard state
  const [db, setDb] = useState<ServicesDB | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('all');
  const [selectedCountryFilter, setSelectedCountryFilter] = useState('all');

  // Requests state
  const [requests, setRequests] = useState<ServiceRequest[] | null>(null);
  const [officeView,setOfficeView]=useState('priority');
  const [requestsSearchQuery, setRequestsSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'web' | 'qms' | 'phone' | 'whatsapp'>('all');
  const [selectedCaseRequest, setSelectedCaseRequest] = useState<ServiceRequest | null>(null);
  const [isNewRequestModalOpen, setIsNewRequestModalOpen] = useState(false);

  const [chatTarget, setChatTarget] = useState<Contact>();
  const openCustomerChat = ({ name, phone }: Contact) => {
    setSelectedCaseRequest(null);
    if (activeScreen === 'whatsapp') return;
    if(!changeActiveScreen('whatsapp'))return;
    setChatTarget({ name, phone });
  };
  const [contact, setContact] = useState<Contact>();
  const startWhatsAppCase = ({ name, phone }: Contact) => {
    setContact({ name, phone });
    setIsNewRequestModalOpen(true);
  };

  const handleCaseUpdateSuccess = (updated: ServiceRequest) => {
    setRequests(prev => prev ? prev.map(r => r.id === updated.id ? updated : r) : null);
    toast.success('پرونده و گردش کار با موفقیت بروزرسانی شد');
  };

  const handleAddManualPhoneRequest = () => {
    setIsNewRequestModalOpen(true);
  };

  // Editor modal state
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null); // null means adding a new service
  const [editorLanguageTab, setEditorLanguageTab] = useState<'fa' | 'en' | 'ar'>('fa');

  // Editor form values
  const [formId, setFormId] = useState('');
  const [formCategory, setFormCategory] = useState(categories[0]);
  const [formServiceFee, setFormServiceFee] = useState('');
  const [formGovFees, setFormGovFees] = useState('');
  const [formWorkingDays, setFormWorkingDays] = useState('');
  const [formUaeActive, setFormUaeActive] = useState(true);
  const [formOmanActive, setFormOmanActive] = useState(false);
  const [formImageUrl, setFormImageUrl] = useState('');
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  // Language specific form values
  const [langData, setLangData] = useState<Record<'en' | 'fa' | 'ar', {
    title: string;
    description: string;
    requirements: string[];
  }>>({
    en: { title: '', description: '', requirements: [''] },
    fa: { title: '', description: '', requirements: [''] },
    ar: { title: '', description: '', requirements: [''] },
  });

  // Check auth status on mount and remove v0 badge watermarks
  useEffect(() => {
    // 1. Dynamic Runtime Style Sheet Injection for badge removal (Instant & Zero CPU impact)
    try {
      if (!document.getElementById('remove-v0-styles')) {
        const style = document.createElement('style');
        style.id = 'remove-v0-styles';
        style.innerHTML = `
          a[href*="v0.dev"],
          a[href*="vercel.com"],
          [class*="v0-badge"],
          [id*="v0-badge"],
          #v0-badge,
          .v0-badge,
          [class*="v0-brand"],
          [id*="v0-brand"],
          [class*="built-with-v0"] {
            display: none !important;
            opacity: 0 !important;
            visibility: hidden !important;
            pointer-events: none !important;
            width: 0 !important;
            height: 0 !important;
            overflow: hidden !important;
          }
        `;
        document.head.appendChild(style);
      }
    } catch (e) {}

    // Fast targeted badge removal without recursive DOM traversal
    const removeBadge = () => {
      try {
        const selectors = [
          'a[href*="v0"]',
          'a[href*="vercel"]',
          '[class*="v0-badge"]',
          '[id*="v0-badge"]',
          '#v0-badge',
          '.v0-badge',
          '[class*="built-with"]'
        ];
        selectors.forEach(sel => {
          document.querySelectorAll(sel).forEach(el => el.remove());
        });
      } catch (e) {}
    };

    removeBadge();
    const timeout = setTimeout(removeBadge, 500);

    // Fast Auth Check
    fetch('/api/auth')
      .then(res => res.json())
      .then(data => {
        setIsAuthenticated(!!data.authenticated);
        if (data.user) {
          setCurrentUser(data.user);
          if (Array.isArray(data.user.allowedScreens) && data.user.allowedScreens.length > 0) {
            const savedScreen = localStorage.getItem('admin_active_screen');
            // 'access' and 'settings' are not per-user screens: they belong to the general manager only
            const canOpenSaved = savedScreen === 'access' || savedScreen === 'settings'
              ? data.user.role === 'superadmin'
              // Reports has no permission of its own: it comes with the cars section
              // the WhatsApp inbox comes with the requests or customers section
              : savedScreen === 'whatsapp'
                ? data.user.allowedScreens.some((s: string) => s === 'requests' || s === 'customers')
                : data.user.allowedScreens.includes(savedScreen === 'reports' ? 'cars' : savedScreen);
            if (!savedScreen || !canOpenSaved) {
              setActiveScreen(defaultScreenFor(data.user.allowedScreens));
            }
          }
        }
      })
      .catch(() => {
        setIsAuthenticated(false);
      })
      .finally(() => {
        setIsCheckingAuth(false);
      });

    return () => {
      clearTimeout(timeout);
    };
  }, []);

  // Fetch databases when authenticated
  useEffect(() => {
    if (isAuthenticated) {
      fetchServices();
      fetchRequests();
    }
  }, [isAuthenticated]);

  const fetchServices = () => {
    fetch('/api/services')
      .then(res => res.json())
      .then(data => {
        if (data && data.en) {
          setDb(data);
        }
      })
      .catch(() => toast.error('خطا در لود اطلاعات خدمات'));
  };

  const requestsFetch = useRef<AbortController | null>(null);
  const [requestsError, setRequestsError] = useState(false);
  const fetchRequests = () => {
    requestsFetch.current?.abort();
    const controller = new AbortController();
    requestsFetch.current = controller;
    setRequestsError(false);
    fetch('/api/requests', { signal: controller.signal })
      .then(res => {
        if (!res.ok) throw new Error(`requests ${res.status}`);
        return res.json();
      })
      .then(data => {
        if (Array.isArray(data)) {
          setRequests(data);
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setRequestsError(true);
        toast.error('خطا در لود اطلاعات درخواست‌ها');
      });
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error('لطفا تمام فیلدها را پر کنید');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setIsAuthenticated(true);
        if (data.user) {
          setCurrentUser(data.user);
          if (Array.isArray(data.user.allowedScreens) && data.user.allowedScreens.length > 0) {
            setActiveScreen(defaultScreenFor(data.user.allowedScreens));
          }
        }
        toast.success(`خوش آمدید ${data.user?.name || ''}! ورود موفقیت‌آمیز بود`);
      } else {
        toast.error(data.error || 'اطلاعات ورود اشتباه است');
      }
    } catch (err) {
      toast.error('خطا در برقراری ارتباط با سرور');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth', { method: 'DELETE' });
      setIsAuthenticated(false);
      setCurrentUser(null);
      setDb(null);
      requestsFetch.current?.abort();
      setRequests(null);
      toast.success('با موفقیت خارج شدید');
    } catch (err) {
      toast.error('خطا در خروج از حساب کاربری');
    }
  };

  // Open editor for adding new service
  const handleAddClick = () => {
    setEditingId(null);
    setFormId('');
    setFormCategory(categories[0]);
    setFormServiceFee('');
    setFormGovFees('');
    setFormWorkingDays('');
    setFormUaeActive(true);
    setFormOmanActive(false);
    setFormImageUrl('');

    setLangData({
      en: { title: '', description: '', requirements: [''] },
      fa: { title: '', description: '', requirements: [''] },
      ar: { title: '', description: '', requirements: [''] },
    });

    setEditorLanguageTab('fa');
    setIsEditorOpen(true);
  };

  // Open editor for editing an existing service
  const handleEditClick = (serviceId: string) => {
    if (!db) return;

    setEditingId(serviceId);
    setFormId(serviceId);

    // Find services in each language
    const serviceEN = db.en.find(s => s.id === serviceId);
    const serviceFA = db.fa.find(s => s.id === serviceId);
    const serviceAR = db.ar.find(s => s.id === serviceId);

    // Common fields (we can pull from FA, or EN)
    const base = serviceFA || serviceEN || serviceAR;
    if (!base) return;

    setFormCategory(base.category || categories[0]);
    setFormServiceFee(base.serviceFee || '');
    setFormGovFees(base.governmentFees || '');
    setFormWorkingDays(base.workingDays || '');
    setFormUaeActive(db.uaeServiceIds.includes(serviceId));
    setFormOmanActive(db.omanServiceIds.includes(serviceId));
    setFormImageUrl(base.imageUrl || '');

    setLangData({
      en: {
        title: serviceEN?.title || '',
        description: serviceEN?.description || '',
        requirements: serviceEN?.requirements && serviceEN.requirements.length > 0 ? [...serviceEN.requirements] : [''],
      },
      fa: {
        title: serviceFA?.title || '',
        description: serviceFA?.description || '',
        requirements: serviceFA?.requirements && serviceFA.requirements.length > 0 ? [...serviceFA.requirements] : [''],
      },
      ar: {
        title: serviceAR?.title || '',
        description: serviceAR?.description || '',
        requirements: serviceAR?.requirements && serviceAR.requirements.length > 0 ? [...serviceAR.requirements] : [''],
      },
    });

    setEditorLanguageTab('fa');
    setIsEditorOpen(true);
  };

  const handleDeleteClick = async (serviceId: string) => {
    if (!db) return;
    const serviceName = db.fa.find(s => s.id === serviceId)?.title || serviceId;
    if (!(await confirmDialog(`خدمت «${serviceName}» برای همیشه حذف می‌شود و قابل بازگشت نیست. ادامه می‌دهید؟`))) return;

    // Filter out the service
    const updatedDb: ServicesDB = {
      en: db.en.filter(s => s.id !== serviceId),
      fa: db.fa.filter(s => s.id !== serviceId),
      ar: db.ar.filter(s => s.id !== serviceId),
      uaeServiceIds: db.uaeServiceIds.filter(id => id !== serviceId),
      omanServiceIds: db.omanServiceIds.filter(id => id !== serviceId),
    };

    setLoading(true);
    try {
      const res = await fetch(`/api/services?id=${encodeURIComponent(serviceId)}`, { method: 'DELETE' });

      if (res.ok) {
        setDb(updatedDb);
        toast.success('خدمت با موفقیت حذف شد');
      } else {
        const errData = await res.json();
        toast.error(errData.error || 'خطا در حذف خدمت');
      }
    } catch (err) {
      toast.error('خطا در حذف خدمت؛ دوباره تلاش کنید');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteRequest = async (requestId: string) => {
    if (!(await confirmDialog('آیا مطمئن هستید که می‌خواهید این درخواست پیگیری ثبت شده را حذف کنید؟'))) return;

    try {
      const res = await fetch(`/api/requests?id=${requestId}`, {
        method: 'DELETE'
      });

      if (res.ok) {
        setRequests(prev => prev ? prev.filter(r => r.id !== requestId) : null);
        toast.success('درخواست پیگیری با موفقیت حذف شد');
      } else {
        const errData = await res.json();
        toast.error(errData.error || 'خطا در حذف درخواست');
      }
    } catch (err) {
      toast.error('خطا در ارتباط با سرور');
    }
  };

  // Requirement row manipulation
  const handleRequirementChange = (lang: 'en' | 'fa' | 'ar', index: number, value: string) => {
    const updated = { ...langData };
    updated[lang].requirements[index] = value;
    setLangData(updated);
  };

  const addRequirementRow = (lang: 'en' | 'fa' | 'ar') => {
    const updated = { ...langData };
    updated[lang].requirements.push('');
    setLangData(updated);
  };

  const removeRequirementRow = (lang: 'en' | 'fa' | 'ar', index: number) => {
    const updated = { ...langData };
    if (updated[lang].requirements.length > 1) {
      updated[lang].requirements.splice(index, 1);
    } else {
      updated[lang].requirements[0] = '';
    }
    setLangData(updated);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    if (file.size > 5 * 1024 * 1024) {
      toast.error('حداکثر حجم تصویر ۵ مگابایت است.');
      return;
    }

    setIsUploadingImage(true);
    const toastId = toast.loading('در حال آپلود و ذخیره‌سازی تصویر...');

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/services/upload', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();

      if (res.ok && data.success) {
        setFormImageUrl(data.url);
        toast.success('تصویر با موفقیت آپلود و در استوریج ذخیره شد.', { id: toastId });
      } else {
        toast.error(data.error || 'خطا در آپلود تصویر', { id: toastId });
      }
    } catch (err) {
      console.error('Image upload error:', err);
      toast.error('ارتباط با سرور برقرار نشد.', { id: toastId });
    } finally {
      setIsUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;

    // Validate
    if (!langData.fa.title || !langData.en.title || !langData.ar.title) {
      toast.error('وارد کردن عنوان خدمت در هر ۳ زبان الزامی است');
      return;
    }

    if (!formUaeActive && !formOmanActive) {
      toast.error('خدمت باید حداقل برای یکی از کشورهای امارات یا عمان فعال باشد');
      return;
    }

    // Determine ID
    let finalId = formId.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
    if (!finalId) {
      // Slugify English Title
      finalId = langData.en.title.trim().toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-');
    }

    if (!finalId) {
      toast.error('شناسه خدمت معتبر نیست. لطفا یک شناسه انگلیسی وارد کنید');
      return;
    }

    // Check duplicate ID if adding new
    if (editingId === null) {
      const exists = db.fa.some(s => s.id === finalId);
      if (exists) {
        toast.error(`خطا: شناسه "${finalId}" تکراری است. لطفا شناسه یکتای دیگری انتخاب کنید.`);
        return;
      }
    }

    // Prepare clean requirements arrays (remove empty elements)
    const cleanRequirements = (lang: 'en' | 'fa' | 'ar') => {
      return langData[lang].requirements
        .map(r => r.trim())
        .filter(r => r !== '');
    };

    // Construct services for each language
    const createServiceObj = (lang: 'en' | 'fa' | 'ar'): Service => {
      const obj: Service = {
        id: finalId,
        title: langData[lang].title.trim(),
        description: langData[lang].description.trim(),
        requirements: cleanRequirements(lang),
        category: formCategory,
      };

      if (formServiceFee.trim()) obj.serviceFee = formServiceFee.trim();
      if (formGovFees.trim()) obj.governmentFees = formGovFees.trim();
      if (formWorkingDays.trim()) obj.workingDays = formWorkingDays.trim();
      if (formImageUrl.trim()) obj.imageUrl = formImageUrl.trim();

      return obj;
    };

    const newEnService = createServiceObj('en');
    const newFaService = createServiceObj('fa');
    const newArService = createServiceObj('ar');

    // Create updated database copy
    let updatedEn = [...db.en];
    let updatedFa = [...db.fa];
    let updatedAr = [...db.ar];
    let updatedUaeIds = [...db.uaeServiceIds];
    let updatedOmanIds = [...db.omanServiceIds];

    if (editingId !== null) {
      // Modify existing
      updatedEn = updatedEn.map(s => s.id === editingId ? newEnService : s);
      updatedFa = updatedFa.map(s => s.id === editingId ? newFaService : s);
      updatedAr = updatedAr.map(s => s.id === editingId ? newArService : s);

      // If ID changed, we must replace it in the lists too
      if (editingId !== finalId) {
        updatedEn = updatedEn.map(s => s.id === editingId ? { ...s, id: finalId } : s);
        updatedFa = updatedFa.map(s => s.id === editingId ? { ...s, id: finalId } : s);
        updatedAr = updatedAr.map(s => s.id === editingId ? { ...s, id: finalId } : s);
        updatedUaeIds = updatedUaeIds.map(id => id === editingId ? finalId : id);
        updatedOmanIds = updatedOmanIds.map(id => id === editingId ? finalId : id);
      }
    } else {
      // Add new
      updatedEn.push(newEnService);
      updatedFa.push(newFaService);
      updatedAr.push(newArService);
    }

    // Sync country lists
    if (formUaeActive) {
      if (!updatedUaeIds.includes(finalId)) updatedUaeIds.push(finalId);
    } else {
      updatedUaeIds = updatedUaeIds.filter(id => id !== finalId);
    }
    if (formOmanActive) {
      if (!updatedOmanIds.includes(finalId)) updatedOmanIds.push(finalId);
    } else {
      updatedOmanIds = updatedOmanIds.filter(id => id !== finalId);
    }

    const updatedDb: ServicesDB = {
      en: updatedEn,
      fa: updatedFa,
      ar: updatedAr,
      uaeServiceIds: updatedUaeIds,
      omanServiceIds: updatedOmanIds,
    };

    setLoading(true);
    try {
      const res = await fetch('/api/services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...updatedDb, onlyId: finalId }),
      });

      if (res.ok) {
        setDb(updatedDb);
        setIsEditorOpen(false);
        toast.success(editingId ? 'تغییرات خدمت با موفقیت ذخیره شد' : 'خدمت جدید با موفقیت اضافه شد');
      } else {
        const errData = await res.json();
        toast.error(errData.error || 'خطا در ذخیره‌سازی اطلاعات');
      }
    } catch (err) {
      toast.error('خطا در ذخیره‌سازی اطلاعات در سرور');
    } finally {
      setLoading(false);
    }
  };

  // Filter services for the display list
  const getFilteredServices = () => {
    if (!db) return [];

    let services = [...db.fa];

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      services = services.filter(s => 
        s.title.toLowerCase().includes(query) || 
        s.id.toLowerCase().includes(query) ||
        (s.description && s.description.toLowerCase().includes(query))
      );
    }

    if (selectedCategoryFilter !== 'all') {
      services = services.filter(s => s.category === selectedCategoryFilter);
    }

    if (selectedCountryFilter !== 'all') {
      if (selectedCountryFilter === 'uae') {
        services = services.filter(s => db.uaeServiceIds.includes(s.id));
      } else if (selectedCountryFilter === 'oman') {
        services = services.filter(s => db.omanServiceIds.includes(s.id));
      } else if (selectedCountryFilter === 'both') {
        services = services.filter(s => db.uaeServiceIds.includes(s.id) && db.omanServiceIds.includes(s.id));
      }
    }

    return services;
  };

  const filteredList = getFilteredServices();

  const formatRequestDate = (dateStr: string) => {
    try {
      const date = new Date(dateStr);
      return date.toLocaleDateString('fa-IR', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return dateStr;
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  // --- 0. AUTH CHECKING SPINNER SCREEN ---
  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen w-full flex-col items-center justify-center bg-[#07111f] font-sans text-white p-4" dir="rtl">
        <div className="flex flex-col items-center gap-3.5">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-gold border-t-transparent shadow-lg shadow-gold/20" />
          <span className="text-xs font-bold text-white/60">درحال بررسی سشن و بارگذاری پنل مدیریت...</span>
        </div>
      </div>
    );
  }

  // --- 1. LOGIN SCREEN ---
  if (!isAuthenticated) {
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#070e1b] via-[#0f1e37] to-[#162a4a] px-4 font-sans text-right" dir="rtl">
        <div className="absolute top-1/4 left-1/4 h-[350px] w-[350px] rounded-full bg-gold/10 blur-[120px]" />
        <div className="absolute bottom-1/4 right-1/4 h-[350px] w-[350px] rounded-full bg-gold/5 blur-[120px]" />

        <Toaster position="bottom-center" toastOptions={{ style: { fontFamily: 'inherit' } }} />

        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="z-10 w-full max-w-[420px] rounded-3xl border border-white/10 bg-white/5 p-8 shadow-2xl backdrop-blur-xl md:p-10"
        >
          {/* Brand Logo & Name */}
          <div className="mb-8 flex flex-col items-center">
            <h2 className="text-2xl font-black text-white tracking-wide mb-1">ابوآرسام</h2>
            <p className="text-xs text-white/60">ورود به پنل مدیریت کل خدمات</p>
          </div>

          <form onSubmit={handleLogin} className="space-y-5">
            {/* Email Field */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-white/80 pr-1">پست الکترونیکی (ایمیل)</label>
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3.5 text-white/40">
                  <Mail className="h-4.5 w-4.5" />
                </div>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  className="w-full rounded-2xl border border-white/10 bg-white/5 py-3 pr-11 pl-4 text-sm text-white placeholder-white/30 outline-none transition-all focus:border-gold/60 focus:bg-white/10 focus:ring-1 focus:ring-gold/30 text-left"
                  dir="ltr"
                />
              </div>
            </div>

            {/* Password Field */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-white/80 pr-1">رمز عبور</label>
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3.5 text-white/40">
                  <Lock className="h-4.5 w-4.5" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-2xl border border-white/10 bg-white/5 py-3 pr-11 pl-12 text-sm text-white placeholder-white/30 outline-none transition-all focus:border-gold/60 focus:bg-white/10 focus:ring-1 focus:ring-gold/30 text-left"
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-white/40 hover:text-white"
                >
                  {showPassword ? <EyeOff className="h-4.5 w-4.5" /> : <Eye className="h-4.5 w-4.5" />}
                </button>
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading}
              className="group relative flex w-full items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-r from-gold to-[#dbb42c] py-3.5 text-sm font-extrabold text-[#0f1e37] shadow-lg shadow-gold/15 transition-all hover:brightness-105 active:scale-98 disabled:opacity-50 cursor-pointer"
            >
              {loading ? (
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#0f1e37] border-t-transparent"></div>
              ) : (
                <span className="flex items-center gap-1.5">
                  ورود به پنل مدیریت
                  <ChevronLeft className="h-4 w-4" />
                </span>
              )}
            </button>
          </form>

          {/* Luxury Tagline */}
          <div className="mt-8 text-center text-[10px] text-white/40 tracking-widest uppercase">
            <span>ARSAM SERVICES</span>
          </div>
        </motion.div>
      </div>
    );
  }

  // --- 2. ADMIN SIDEBAR NAVIGATION ---
  // Called as a plain function (not rendered as <Component />) so it is not remounted on every parent re-render,
  // which reset the sidebar scroll position and replayed the submenu animation (buttons appeared to jump)
  const renderSidebar = () => {
    const isAllowed = (screen: 'services' | 'requests' | 'qms' | 'customers' | 'cars') => {
      if (!currentUser || !currentUser.allowedScreens) return true;
      return currentUser.allowedScreens.includes(screen);
    };

    return (
      <div className="flex flex-col h-full overflow-y-auto bg-navy text-white text-right" dir="rtl">
        {/* Brand Header & User Badge */}
        <div className="shrink-0 p-5 border-b border-white/10 flex flex-col items-center select-none space-y-1 text-center">
          <h2 className="text-base font-extrabold text-gold leading-none">ابوآرسام</h2>
          <span className="text-[9px] font-bold text-white/40 uppercase tracking-widest">پنل مدیریت ادمین</span>
          {currentUser && (
            <div className="mt-2 pt-2 border-t border-white/10 w-full flex flex-col items-center">
              <span className="text-[11px] font-extrabold text-white">{currentUser.name}</span>
              <span className="text-[9px] text-emerald-400 font-mono mt-0.5 dir-ltr">{currentUser.email}</span>
            </div>
          )}
        </div>

        {/* Navigation Items */}
        <nav className="shrink-0 px-4 py-6 space-y-2">
          {isAllowed('services') && (
            <button
              onClick={() => {
                changeActiveScreen('services');
              }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
                activeScreen === 'services'
                  ? 'bg-gold text-[#0f1e37] shadow-lg shadow-gold/15'
                  : 'text-white/70 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Briefcase className="h-4.5 w-4.5 shrink-0" />
              مدیریت خدمات
            </button>
          )}

          {isAllowed('requests') && (
            <button
              className={'flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-right text-xs font-bold '+(activeScreen==='requests'&&officeView==='invoices'?'bg-gold text-[#0f1e37]':'text-white/70 hover:bg-white/5')}
              onClick={()=>{if(changeActiveScreen('requests')) setOfficeView('invoices')}}
            ><FileText className="h-4.5 w-4.5" />صورتحساب‌های دفتر</button>
          )}
          {isAllowed('requests') && (
            <button
              onClick={() => {
                if(changeActiveScreen('requests')) setOfficeView('priority');
              }}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
                activeScreen === 'requests' && officeView!=='invoices' && officeView!=='alerts'
                  ? 'bg-gold text-[#0f1e37] shadow-lg shadow-gold/15'
                  : 'text-white/70 hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <Mail className="h-4.5 w-4.5 shrink-0" />
                درخواست‌های ارسالی
              </span>
              {requests && requests.length > 0 && (
                <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-black shrink-0 ${
                  activeScreen === 'requests' ? 'bg-[#0f1e37] text-gold' : 'bg-gold text-[#0f1e37]'
                }`}>
                  {requests.length}
                </span>
              )}
            </button>
          )}

          {isAllowed('qms') && (
            <button
              onClick={() => {
                changeActiveScreen('qms');
              }}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
                activeScreen === 'qms'
                  ? 'bg-gold text-[#0f1e37] shadow-lg shadow-gold/15'
                  : 'text-white/70 hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <Users className="h-4.5 w-4.5 shrink-0" />
                مدیریت صف QMS
              </span>
            </button>
          )}

          {isAllowed('customers') && (
            <button
              onClick={() => {
                changeActiveScreen('customers');
              }}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
                activeScreen === 'customers'
                  ? 'bg-gold text-[#0f1e37] shadow-lg shadow-gold/15'
                  : 'text-white/70 hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <Users className="h-4.5 w-4.5 shrink-0 text-amber-400" />
                مدیریت مشتریان (CRM)
              </span>
            </button>
          )}

          {(isAllowed('requests') || isAllowed('customers')) && (
            <button
              onClick={() => {
                changeActiveScreen('whatsapp');
              }}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
                activeScreen === 'whatsapp'
                  ? 'bg-gold text-[#0f1e37] shadow-lg shadow-gold/15'
                  : 'text-white/70 hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <MessageCircle className="h-4.5 w-4.5 shrink-0 text-emerald-400" />
                صندوق واتس‌اپ
              </span>
            </button>
          )}

          {/* CAR MANAGEMENT WITH SUBCATEGORIES */}
          {isAllowed('cars') && (
            <div className="space-y-1">
              <button
                onClick={() => {
                  if (activeScreen === 'cars') {
                    setIsCarMenuOpen(!isCarMenuOpen);
                  } else {
                    changeActiveScreen('cars');
                    setIsCarMenuOpen(true);
                  }
                }}
                className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
                  activeScreen === 'cars'
                    ? 'bg-gold text-[#0f1e37] shadow-lg shadow-gold/15'
                    : 'text-white/70 hover:bg-white/5 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Car className="h-4.5 w-4.5 shrink-0 text-emerald-400" />
                  <span>مدیریت خودروها</span>
                </span>
                <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isCarMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Subcategories */}
              <AnimatePresence>
                {(isCarMenuOpen || activeScreen === 'cars') && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="pr-3 pl-1 space-y-1 py-1 border-r-2 border-gold/30 mr-3 overflow-hidden"
                  >
                    <button
                      onClick={() => {
                        changeActiveScreen('cars');
                        changeCarSubTab('contracts');
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                        activeScreen === 'cars' && carSubTab === 'contracts'
                          ? 'bg-gold/25 text-gold border border-gold/40'
                          : 'text-white/60 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <FileText size={13} className="text-blue-400 shrink-0" />
                      <span>قراردادها و تحویل</span>
                    </button>

                    <button
                      onClick={() => {
                        changeActiveScreen('cars');
                        changeCarSubTab('calendar');
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                        activeScreen === 'cars' && carSubTab === 'calendar'
                          ? 'bg-gold/25 text-gold border border-gold/40'
                          : 'text-white/60 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <Calendar size={13} className="text-gold shrink-0" />
                      <span>تقویم خودروها</span>
                    </button>

                    <button
                      onClick={() => {
                        changeActiveScreen('cars');
                        changeCarSubTab('accounting');
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                        activeScreen === 'cars' && carSubTab === 'accounting'
                          ? 'bg-gold/25 text-gold border border-gold/40'
                          : 'text-white/60 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <DollarSign size={13} className="text-emerald-400 shrink-0" />
                      <span>حسابداری اجاره</span>
                    </button>

                    <button
                      onClick={() => {
                        changeActiveScreen('cars');
                        changeCarSubTab('fleet');
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                        activeScreen === 'cars' && carSubTab === 'fleet'
                          ? 'bg-gold/25 text-gold border border-gold/40'
                          : 'text-white/60 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <Car size={13} className="text-emerald-400 shrink-0" />
                      <span>ناوگان خودروها</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* REPORTS (same access as the cars section) */}
          {isAllowed('cars') && (
            <button
              onClick={() => {
                changeActiveScreen('reports');
              }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
                activeScreen === 'reports'
                  ? 'bg-gold text-[#0f1e37] shadow-lg shadow-gold/15'
                  : 'text-white/70 hover:bg-white/5 hover:text-white'
              }`}
            >
              <BarChart3 className="h-4.5 w-4.5 shrink-0 text-amber-400" />
              گزارشات
            </button>
          )}

          {/* ACCESS MANAGEMENT (general manager only) */}
          {currentUser?.role === 'superadmin' && (
            <button
              onClick={() => {
                changeActiveScreen('access');
              }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
                activeScreen === 'access'
                  ? 'bg-gold text-[#0f1e37] shadow-lg shadow-gold/15'
                  : 'text-white/70 hover:bg-white/5 hover:text-white'
              }`}
            >
              <ShieldCheck className="h-4.5 w-4.5 shrink-0 text-sky-400" />
              مدیریت دسترسی‌ها
            </button>
          )}

          {/* SETTINGS (general manager only): company signature for contracts */}
          {currentUser?.role==='superadmin' && <button
            onClick={()=>{if(changeActiveScreen('requests'))setOfficeView('alerts')}}
            className={'flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-right text-xs font-bold '+(activeScreen==='requests'&&officeView==='alerts'?'bg-gold text-[#0f1e37]':'text-white/70 hover:bg-white/5')}>
            <Bell size={18}/>هشدارها
          </button>}
          {currentUser?.role === 'superadmin' && (
            <button
              onClick={() => {
                changeActiveScreen('settings');
              }}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
                activeScreen === 'settings'
                  ? 'bg-gold text-[#0f1e37] shadow-lg shadow-gold/15'
                  : 'text-white/70 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Settings className="h-4.5 w-4.5 shrink-0 text-white/60" />
              تنظیمات
            </button>
          )}
        </nav>

        {/* Sidebar Footer / Action buttons */}
        <div className="shrink-0 p-4 border-t border-white/10 space-y-2 select-none">
          <button
            onClick={() => {
              handleInstallPWA();
              setIsMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-2xl text-xs font-black text-gold bg-gold/10 hover:bg-gold/20 border border-gold/30 transition-all cursor-pointer"
          >
            <Plus className="h-4.5 w-4.5 shrink-0" />
            نصب و افزودن به صفحه اصلی
          </button>
          <a
            href="/"
            target="_blank"
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-2xl text-xs font-bold text-white/60 hover:bg-white/5 hover:text-white transition-all"
          >
            <ExternalLink className="h-4.5 w-4.5 shrink-0" />
            مشاهده لندینگ پیج
          </a>
          <button
            onClick={() => {
              handleLogout();
              setIsMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-xs font-bold text-red-400 hover:bg-red-500/10 hover:text-red-300 transition-all cursor-pointer"
          >
            <LogOut className="h-4.5 w-4.5 shrink-0" />
            خروج از حساب
          </button>
        </div>
      </div>
    );
  };

  // --- 3. REQUESTS SCREEN RENDER (Rich Dark Navy Cards + Workflow Modal) ---
  const renderRequestsScreen = () => {
    if (!requests) {
      return (
        <div className="flex h-64 items-center justify-center rounded-2xl border border-white/10 bg-[#0b172a] shadow-xl text-white">
          <div className="flex flex-col items-center gap-3">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-gold border-t-transparent"></div>
            <span className="text-xs font-bold text-white/50">درحال دریافت تمامی درخواست‌ها...</span>
          </div>
        </div>
      );
    }

    const filteredRequests = requests.filter(r => {
      const matchSearch =
        r.name.toLowerCase().includes(requestsSearchQuery.toLowerCase()) ||
        r.phone.toLowerCase().includes(requestsSearchQuery.toLowerCase()) ||
        r.serviceTitle.toLowerCase().includes(requestsSearchQuery.toLowerCase()) ||
        (r.description && r.description.toLowerCase().includes(requestsSearchQuery.toLowerCase()));

      const matchSource =
        sourceFilter === 'all' ? true : (r.source || 'web') === sourceFilter;

      return matchSearch && matchSource;
    });

    const tabStyle = 'flex min-h-11 items-center justify-center gap-2 rounded-xl px-2 py-2 text-xs font-bold text-white/70 hover:text-white focus-visible:outline-2 focus-visible:outline-white data-[state=active]:bg-gold data-[state=active]:text-[#0f1e37] sm:px-5 sm:text-sm';

    return (
      <Tabs.Root value={officeView} onValueChange={view=>{if(allowCaseExit())setOfficeView(view)}} className="space-y-4 animate-fadeIn text-white" dir="rtl">
        <Tabs.List aria-label="نمایش پرونده‌ها" className="grid grid-cols-2 gap-1 rounded-2xl border border-white/10 bg-[#0b172a] p-1 sm:flex sm:w-fit">
          <Tabs.Trigger value="priority" className={tabStyle}>
            اولویت تماس امروز
          </Tabs.Trigger>
          <Tabs.Trigger value="invoices" className={tabStyle}>صورتحساب‌ها</Tabs.Trigger>
          {currentUser?.role==='superadmin'&&<Tabs.Trigger value="alerts" className={tabStyle}>هشدارها</Tabs.Trigger>}
          <Tabs.Trigger value="requests"  className={tabStyle}>
            <span>درخواست‌ها و تسک‌های ادامه‌دار</span>
            <span className="rounded-full border border-current px-2 text-xs tabular-nums">{filteredRequests.length}</span>
          </Tabs.Trigger>
        </Tabs.List>
        {currentUser?.role==='superadmin'&&<Tabs.Content value="alerts"><OfficeBoard alerts onChat={openCustomerChat} refreshRequests={fetchRequests}/></Tabs.Content>}
        <Tabs.Content value="invoices"><OfficeBoard onChat={openCustomerChat} invoices refreshRequests={fetchRequests}/></Tabs.Content>
        <Tabs.Content value="priority">
          <OfficeBoard onChat={openCustomerChat} refreshRequests={fetchRequests} />
        </Tabs.Content>
        <Tabs.Content value="requests" className="space-y-4">
        {/* Header, Source Filters & Search */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#0b172a] p-4 rounded-2xl border border-white/10 shadow-lg">
          <div>
            <h2 className="text-base font-black text-white">مدیریت درخواست‌ها</h2>
            <p className="text-[11px] text-white/40 mt-0.5">مدیریت پرونده‌ها، گردش کار، فازهای اجرایی و مدارک مشتریان</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Source Filter Pills */}
            <div className="flex flex-wrap items-center gap-1 bg-[#0f1e37] p-1 rounded-xl border border-white/10">
              {[
                { id: 'all', label: 'همه سورس‌ها' },
                { id: 'web', label: '🌐 آنلاین' },
                { id: 'qms', label: '🏛️ حضوری' },
                { id: 'phone', label: '📞 تلفنی' },
                { id: 'whatsapp', label: 'واتساپ' },
              ].map(sf => (
                <button
                  key={sf.id}
                  onClick={() => setSourceFilter(sf.id as any)}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer border"
                  style={{
                    background: sourceFilter === sf.id ? '#c9a227' : 'transparent',
                    color: sourceFilter === sf.id ? '#0f1e37' : 'rgba(255,255,255,0.6)',
                    borderColor: sourceFilter === sf.id ? '#c9a227' : 'transparent',
                  }}
                >
                  {sf.label}
                </button>
              ))}
            </div>

            {/* Manual Phone Request Button */}
            <button
              onClick={handleAddManualPhoneRequest}
              className="px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer flex items-center gap-1.5 transition-all hover:brightness-110 bg-gold text-[#0f1e37] shadow-md shrink-0"
            >
              <Plus size={14} />
              <span>ثبت درخواست جدید / تلفنی</span>
            </button>

            {/* Search */}
            <div className="relative w-full sm:w-52">
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-white/30">
                <Search className="h-3.5 w-3.5" />
              </div>
              <input
                type="text"
                value={requestsSearchQuery}
                onChange={(e) => setRequestsSearchQuery(e.target.value)}
                placeholder="جستجو..."
                className="w-full rounded-xl border border-white/10 bg-[#0f1e37] py-1.5 pr-8 pl-3 text-xs text-white placeholder-white/30 outline-none focus:border-gold"
              />
            </div>
          </div>
        </div>

        {/* Requests Cards Grid (3 Columns matching QMS cards design) */}
        {filteredRequests.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredRequests.map(req => {
              const cleanPhone = req.phone.replace(/[^0-9+]/g, '');
              const whatsappUrl = `https://wa.me/${cleanPhone}`;
              const reqSource = req.source || 'web';
              const reqStatus = req.queueStatus || 'waiting';

              const statusColors: Record<string, { label: string; color: string; bg: string; border: string }> = {
                waiting:      { label: 'در انتظار بررسی', color: '#94a3b8', bg: 'rgba(148,163,184,0.12)', border: 'rgba(148,163,184,0.3)' },
                in_progress:  { label: 'در حال اقدام',     color: '#c9a227', bg: 'rgba(201,162,39,0.18)', border: 'rgba(201,162,39,0.45)' },
                pending_docs: { label: 'منتظر مدارک',    color: '#f97316', bg: 'rgba(249,115,22,0.18)', border: 'rgba(249,115,22,0.45)' },
                gov_process:  { label: 'امور دولتی',      color: '#60a5fa', bg: 'rgba(59,130,246,0.18)', border: 'rgba(59,130,246,0.45)' },
                completed:    { label: 'تکمیل شد',        color: '#34d399', bg: 'rgba(52,211,153,0.15)', border: 'rgba(52,211,153,0.35)' },
                absent:       { label: 'معلق',             color: '#f87171', bg: 'rgba(248,113,113,0.15)', border: 'rgba(248,113,113,0.35)' },
              };

              const stCfg = statusColors[reqStatus] || statusColors.waiting;

              return (
                <div
                  key={req.id}
                  className="rounded-2xl border bg-[#0b172a] shadow-xl transition-all relative overflow-hidden text-right flex flex-col justify-between"
                  style={{
                    borderColor: stCfg.border,
                  }}
                >
                  {/* Side Status Bar */}
                  <div
                    className="absolute top-0 right-0 bottom-0 w-1.5"
                    style={{ background: stCfg.color }}
                  />

                  {/* Card Content */}
                  <div className="p-4 pb-2.5 pr-4.5 space-y-2.5">
                    {/* Header Row: Number/Avatar + Name + Status & Source badges */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        {req.queueNumber != null ? (
                          <div
                            className="flex flex-col items-center justify-center w-12 h-12 rounded-xl shrink-0 font-black border shadow-xs"
                            style={{ background: stCfg.bg, borderColor: stCfg.border, color: stCfg.color }}
                          >
                            <span className="text-[8px] leading-none mb-0.5 opacity-80">نوبت</span>
                            <span className="text-xl leading-none font-black">{req.queueNumber}</span>
                          </div>
                        ) : (
                          <div className="h-10 w-10 rounded-xl bg-gold/15 text-gold border border-gold/30 flex items-center justify-center font-black text-sm shrink-0 shadow-xs">
                            {req.name.charAt(0)}
                          </div>
                        )}

                        <div className="min-w-0">
                          <h4 className="font-extrabold text-white text-xs truncate max-w-[140px]">{req.name}</h4>
                          <span className="text-[10px] text-white/40 block mt-0.5">
                            {formatRequestDate(req.createdAt)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1">
                        <span
                          className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border"
                          style={{ color: stCfg.color, background: stCfg.bg, borderColor: stCfg.border }}
                        >
                          {stCfg.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[9px] font-bold bg-white/5 border border-white/10 text-white/60">
                          {reqSource === 'whatsapp' ? 'واتساپ' : reqSource === 'qms' ? '🏛️ حضوری' : reqSource === 'phone' ? '📞 تلفنی' : '🌐 آنلاین'}
                        </span>
                      </div>
                    </div>

                    {/* Phone & Service */}
                    <div className="py-2 border-t border-white/10 space-y-1">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-white/40 text-[10px]">تلفن:</span>
                        <span className="flex items-center gap-1.5">
                          <bdo dir="ltr" className="font-mono font-black text-white text-xs tracking-wide inline-block whitespace-nowrap" style={{ unicodeBidi: 'bidi-override', direction: 'ltr' }}>
                            {req.phone}
                          </bdo>
                          <BlacklistButton phone={req.phone} name={req.name} onDone={fetchRequests} />
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-white/40 text-[10px]">خدمت:</span>
                        <span className="font-extrabold text-white/90 text-xs truncate max-w-[160px]">{req.serviceTitle}</span>
                      </div>
                    </div>

                    {/* Description note */}
                    <div className="bg-[#07111f] p-2.5 rounded-xl border border-white/8 text-[11px] text-white/70 leading-relaxed min-h-[40px] max-h-16 overflow-hidden font-medium">
                      {req.description || 'توضیحات اولیه ثبت نشده است.'}
                    </div>

                    {/* Files attached summary */}
                    {(req.files?.length||0)+(req.caseFiles?.length||0) > 0 && (
                      <div className="flex items-center justify-between text-[10px] text-gold font-bold bg-gold/10 px-2.5 py-1 rounded-lg border border-gold/20">
                        <span>📎 {(req.files?.length||0)+(req.caseFiles?.length||0)} مدرک و فایل پیوست</span>
                        <span className="text-white/40 font-normal">مشاهده</span>
                      </div>
                    )}
                  </div>

                  {/* Footer Actions */}
                  <div className="flex items-center justify-between gap-1.5 px-4 py-2 border-t border-white/10 bg-[#07111f]/60">
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => openCustomerChat(req)}
                        className="rounded-lg bg-emerald-500/15 px-2 py-1.5 text-[11px] text-emerald-300">چت</button>
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25 transition-all"
                        title="واتساپ"
                      >
                        <MessageSquare size={13} />
                      </a>
                      <a
                        href={`tel:${cleanPhone}`}
                        className="p-1.5 rounded-lg bg-white/5 text-white/70 border border-white/10 hover:bg-white/10 transition-all"
                        title="تماس"
                      >
                        <Phone size={13} />
                      </a>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {/* Case Workflow & Files Modal Trigger */}
                      <button
                        onClick={() => setSelectedCaseRequest(req)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-[10px] font-black transition-all cursor-pointer bg-gold/20 text-gold border border-gold/30 hover:bg-gold/30 shadow-xs"
                      >
                        <span>📂 گردش کار پرونده</span>
                      </button>

                      <button
                        onClick={() => handleDeleteRequest(req.id)}
                        className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15 transition-all cursor-pointer"
                        title="حذف"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex h-64 items-center justify-center rounded-2xl border border-white/10 bg-[#0b172a] shadow-xl text-white/40">
            <div className="flex flex-col items-center gap-1.5">
              <AlertTriangle className="h-6 w-6 text-amber-500" />
              <span className="font-bold text-xs">هیچ درخواستی یافت نشد.</span>
            </div>
          </div>
        )}
        </Tabs.Content>
      </Tabs.Root>
    );
  };

  // --- 4. SERVICES LIST RENDER (Rich Dark Navy Theme) ---
  const renderServicesScreen = () => {
    if (!db) {
      return (
        <div className="flex h-80 items-center justify-center rounded-2xl border border-white/10 bg-[#0b172a] shadow-xl text-white">
          <div className="flex flex-col items-center gap-4">
            <div className="h-8 w-8 animate-spin rounded-full border-3 border-gold border-t-transparent"></div>
            <span className="text-sm font-semibold text-white/50">درحال دریافت اطلاعات از دیتابیس خدمات...</span>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-6 animate-fadeIn text-white" dir="rtl">
        {/* Quick Stat Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Card 1 */}
          <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0b172a] p-5 shadow-lg">
            <div className="absolute top-0 right-0 h-1 w-full bg-gold"></div>
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-white/50">کل خدمات ثبت شده</span>
                <h3 className="mt-2 text-2xl font-black text-white">{db.fa.length} خدمت</h3>
              </div>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gold/15 text-gold border border-gold/30">
                <Briefcase className="h-5.5 w-5.5" />
              </div>
            </div>
          </div>

          {/* Card 2 */}
          <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0b172a] p-5 shadow-lg">
            <div className="absolute top-0 right-0 h-1 w-full bg-emerald-400"></div>
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-white/50">خدمات فعال در عمان</span>
                <h3 className="mt-2 text-2xl font-black text-white">{db.omanServiceIds.length} خدمت</h3>
              </div>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-400/15 text-emerald-400 border border-emerald-400/30">
                <Globe className="h-5.5 w-5.5" />
              </div>
            </div>
          </div>
        </div>

        {/* Filter and Management Bar */}
        <div className="rounded-2xl border border-white/10 bg-[#0b172a] p-4 shadow-lg">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            
            {/* Search & Filters */}
            <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
              {/* Search Input */}
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-white/30">
                  <Search className="h-4 w-4" />
                </div>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجو در عنوان یا شناسه..."
                  className="w-full rounded-xl border border-white/10 bg-[#0f1e37] py-2.5 pr-9 pl-4 text-xs text-white placeholder-white/30 outline-none focus:border-gold"
                />
              </div>

              {/* Category Filter */}
              <select
                value={selectedCategoryFilter}
                onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                className="w-full max-w-full truncate rounded-xl border border-white/10 bg-[#0f1e37] px-3 py-2.5 text-xs text-white outline-none focus:border-gold cursor-pointer"
              >
                <option value="all">همه دسته‌بندی‌ها</option>
                {categories.map(cat => (
                  <option key={cat} value={cat}>{categoryTranslations[cat]}</option>
                ))}
              </select>

              {/* Country Filter */}
              <select
                value={selectedCountryFilter}
                onChange={(e) => setSelectedCountryFilter(e.target.value)}
                className="w-full max-w-full truncate rounded-xl border border-white/10 bg-[#0f1e37] px-3 py-2.5 text-xs text-white outline-none focus:border-gold cursor-pointer"
              >
                <option value="all">همه کشورها (سلطان‌نشین عمان)</option>
                <option value="oman">فقط سلطان‌نشین عمان</option>
              </select>
            </div>

            {/* Add Service Button */}
            <button
              onClick={handleAddClick}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-gold px-5 py-2.5 text-xs font-black text-[#0f1e37] hover:brightness-110 shadow-md transition-all cursor-pointer shrink-0"
            >
              <Plus className="h-4.5 w-4.5" />
              افزودن خدمت جدید
            </button>

          </div>
        </div>

        {/* Services Table List */}
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0b172a] shadow-xl">
          <div className="overflow-x-auto w-full">
            <table className="w-full min-w-[650px] table-auto border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#0f1e37]/90 text-gold font-extrabold">
                  <th className="py-4.5 px-4 font-extrabold">عنوان خدمت (فارسی)</th>
                  <th className="py-4.5 px-4 font-extrabold">دسته‌بندی</th>
                  <th className="py-4.5 px-4 font-extrabold">هزینه خدمات / کارمزد</th>
                  <th className="py-4.5 px-4 font-extrabold text-center">کشور</th>
                  <th className="py-4.5 px-4 font-extrabold text-center">ترجمه‌ها</th>
                  <th className="py-4.5 px-4 font-extrabold text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredList.length > 0 ? (
                  filteredList.map((service) => {
                    const inUae = db.uaeServiceIds.includes(service.id);
                    const inOman = db.omanServiceIds.includes(service.id);
                    
                    const hasEn = db.en.some(s => s.id === service.id && s.title.trim() !== '');
                    const hasAr = db.ar.some(s => s.id === service.id && s.title.trim() !== '');

                    return (
                      <tr key={service.id} className="hover:bg-white/5 transition-colors">
                        <td className="py-4 px-4">
                          <div className="font-bold text-white text-[13px]">{service.title}</div>
                          <div className="mt-1 font-mono text-[10px] text-white/50 select-all bg-black/30 px-2 py-0.5 rounded border border-white/10 inline-block">{service.id}</div>
                        </td>
                        
                        <td className="py-4 px-4 text-white/60 font-semibold">
                          {categoryTranslations[service.category || ''] || service.category}
                        </td>

                        <td className="py-4 px-4 font-extrabold text-gold tracking-wide">
                          {service.serviceFee || 'ثبت نشده'}
                        </td>

                        <td className="py-4 px-4 text-center">
                          <div className="flex justify-center gap-1.5">
                            {inOman ? (
                              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400 border border-emerald-500/30">عمان</span>
                            ) : (
                              <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-bold text-red-400 border border-red-500/30">غیرفعال</span>
                            )}
                          </div>
                        </td>

                        <td className="py-4 px-4 text-center">
                          <div className="flex justify-center gap-1">
                            <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[9px] font-extrabold text-white/80 border border-white/10">FA</span>
                            <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold border ${hasEn ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' : 'bg-red-500/15 text-red-400 border-red-500/30'}`}>EN</span>
                            <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold border ${hasAr ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : 'bg-red-500/15 text-red-400 border-red-500/30'}`}>AR</span>
                          </div>
                        </td>

                        <td className="py-4 px-4 text-center">
                          <div className="flex justify-center gap-1.5">
                            <button
                              onClick={() => handleEditClick(service.id)}
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#0f1e37] text-white hover:border-gold hover:bg-gold/20 transition-all active:scale-95 cursor-pointer"
                              title="ویرایش خدمت"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteClick(service.id)}
                              style={service.id === 'other-services' ? { visibility: 'hidden' } : undefined}
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-500/20 bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-all active:scale-95 cursor-pointer"
                              title="حذف خدمت"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6} className="py-12 px-4 text-center">
                      <div className="flex flex-col items-center justify-center gap-2 text-white/40">
                        <AlertTriangle className="h-8 w-8 text-amber-500" />
                        <span className="font-bold text-[13px]">هیچ خدمتی منطبق با فیلترها و جستجوی شما یافت نشد.</span>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  // --- 4.5 DETAILED FULL-PAGE SERVICE EDITOR VIEW (Rich Dark Navy Theme) ---
  const renderServiceEditor = () => {
    return (
      <div className="space-y-6 animate-fadeIn text-white" dir="rtl">
        {/* Editor Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border border-white/10 bg-[#0b172a] rounded-3xl p-5 gap-4 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gold/15 text-gold border border-gold/30 shrink-0">
              <FileText className="h-5.5 w-5.5 text-gold" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-white">
                {editingId ? `ویرایش خدمت: ${langData.fa.title || editingId}` : 'افزودن خدمت جدید'}
              </h2>
              <p className="text-[10px] text-white/40 mt-1 font-bold">
                مشخصات، دسته‌بندی، مبالغ هزینه‌ها و الزامات خدمت را در زبان‌های مختلف ویرایش و ثبت نهایی کنید.
              </p>
            </div>
          </div>
          
          <button
            type="button"
            onClick={() => setIsEditorOpen(false)}
            className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-white/10 bg-[#0f1e37] text-[11px] font-bold text-white hover:bg-white/10 transition-colors shadow-sm cursor-pointer self-start sm:self-center"
          >
            <X className="h-4 w-4" />
            <span>انصراف و بازگشت</span>
          </button>
        </div>

        {/* Spacious Grid Layout */}
        <form onSubmit={handleSaveService} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          
          {/* Right Column: Settings & Configs (lg:col-span-4) */}
          <div className="lg:col-span-4 space-y-6">
            
            {/* Card 1: Basic Configs */}
            <div className="rounded-3xl border border-white/10 bg-[#0b172a] p-5.5 shadow-xl space-y-4">
              <h3 className="text-[11px] font-black text-white flex items-center gap-2 border-b border-white/10 pb-3">
                <Layers className="h-4.5 w-4.5 text-gold" />
                <span>تنظیمات پایه سیستم</span>
              </h3>
              
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-extrabold text-white/80">شناسه انگلیسی یکتا (ID) *</label>
                  <input
                    type="text"
                    value={formId}
                    onChange={(e) => setFormId(e.target.value)}
                    disabled={editingId !== null}
                    placeholder="مثال: company-registration"
                    className="w-full rounded-xl border border-white/10 bg-[#0f1e37] disabled:opacity-50 px-3 py-2.5 text-xs text-white placeholder-white/30 outline-none focus:border-gold font-sans text-left"
                    required
                  />
                  <p className="text-[9px] text-white/40 leading-normal">شناسه یکتای خدمت که در آدرس‌های وب‌سایت استفاده می‌شود و غیرقابل تغییر است.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-extrabold text-white/80">دسته‌بندی خدمت</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#0f1e37] px-3 py-2.5 text-xs text-white outline-none focus:border-gold cursor-pointer"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {categoryTranslations[cat as keyof typeof categoryTranslations] || cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Card 2: Country Targets */}
            <div className="rounded-3xl border border-white/10 bg-[#0b172a] p-5.5 shadow-xl space-y-4">
              <h3 className="text-[11px] font-black text-white flex items-center gap-2 border-b border-white/10 pb-3">
                <Globe className="h-4.5 w-4.5 text-gold" />
                <span>کشورهای مقصد فعال</span>
              </h3>
              
              <div className="space-y-3 bg-[#0f1e37] p-4 rounded-2xl border border-white/8">
                <p className="text-[9px] text-white/40 font-bold leading-normal">این خدمت در پورتال کدام کشورها به کاربران نمایش داده شود؟</p>
                
                <div className="flex flex-col gap-3.5 mt-2">
                  <label className="flex items-center gap-2 text-xs font-bold text-white cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={formUaeActive}
                      onChange={(e) => setFormUaeActive(e.target.checked)}
                      className="rounded text-gold focus:ring-gold/30 h-4.5 w-4.5 cursor-pointer"
                    />
                    <span>امارات متحده عربی (دبی)</span>
                  </label>

                  <label className="flex items-center gap-2 text-xs font-bold text-white cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={formOmanActive}
                      onChange={(e) => setFormOmanActive(e.target.checked)}
                      className="rounded text-gold focus:ring-gold/30 h-4.5 w-4.5 cursor-pointer"
                    />
                    <span>سلطنت عمان (مسقط)</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Card 3: Image Upload & Storage */}
            <div className="rounded-3xl border border-white/10 bg-[#0b172a] p-5.5 shadow-xl space-y-4">
              <h3 className="text-[11px] font-black text-white flex items-center gap-2 border-b border-white/10 pb-3">
                <ImageIcon className="h-4.5 w-4.5 text-gold" />
                <span>تصویر لنداسکیپ خدمت</span>
              </h3>
              
              <div className="space-y-4">
                <div className="flex gap-2">
                  <label className={`flex-1 flex items-center justify-center gap-2 rounded-xl border border-dashed border-gold/40 bg-gold/10 hover:bg-gold/20 px-4 py-3 text-xs font-bold text-gold cursor-pointer transition-all ${isUploadingImage ? 'opacity-50 pointer-events-none' : ''}`}>
                    <svg className="w-4.5 h-4.5 text-gold shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                    </svg>
                    <span>{isUploadingImage ? 'در حال آپلود...' : 'انتخاب و آپلود تصویر'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                      disabled={isUploadingImage}
                    />
                  </label>
                  
                  {formImageUrl && (
                    <button
                      type="button"
                      onClick={() => setFormImageUrl('')}
                      className="px-3 rounded-xl border border-red-500/30 bg-red-500/15 hover:bg-red-500/25 text-red-400 text-[11px] font-extrabold transition-all cursor-pointer shrink-0"
                    >
                      حذف
                    </button>
                  )}
                </div>

                <div className="relative">
                  <input
                    type="text"
                    value={formImageUrl}
                    onChange={(e) => setFormImageUrl(e.target.value)}
                    placeholder="آدرس تصویر یا لینک مستقیم"
                    className="w-full rounded-xl border border-white/10 bg-[#0f1e37] px-3 py-2 text-[10px] text-white placeholder-white/30 outline-none focus:border-gold font-sans"
                    dir="ltr"
                  />
                  {formImageUrl && (
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-2 w-2 rounded-full bg-emerald-400" />
                  )}
                </div>

                {/* Preview Aspect Video */}
                {formImageUrl ? (
                  <div className="relative group rounded-2xl border border-white/10 overflow-hidden bg-[#07111f] w-full aspect-video flex items-center justify-center shadow-inner">
                    <img
                      src={formImageUrl}
                      alt="پیش‌نمایش تصویر"
                      className="object-cover w-full h-full"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = 'none';
                      }}
                    />
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center">
                      <a
                        href={formImageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[10px] bg-gold text-[#0f1e37] font-black rounded-lg px-2.5 py-1 transition-all"
                      >
                        مشاهده اندازه اصلی
                      </a>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-white/10 bg-[#07111f] w-full aspect-video flex flex-col items-center justify-center text-center p-4">
                    <svg className="w-8 h-8 text-white/20 mb-1.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    <span className="text-[10px] text-white/40 font-bold">تصویری بارگذاری نشده است</span>
                  </div>
                )}
              </div>
            </div>

          </div>

          {/* Left Column: Details & Financials (lg:col-span-8) */}
          <div className="lg:col-span-8 space-y-6">
            
            {/* Card 4: Financials & Timeline (Horizontal Grid) */}
            <div className="rounded-3xl border border-white/10 bg-[#0b172a] p-6 shadow-xl space-y-4">
              <h3 className="text-[11px] font-black text-white flex items-center gap-2 border-b border-white/10 pb-3">
                <DollarSign className="h-4.5 w-4.5 text-gold" />
                <span>هزینه‌ها و زمان‌بندی انجام کار</span>
              </h3>
              
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-extrabold text-white/80">هزینه خدمات (Service Fee)</label>
                  <input
                    type="text"
                    value={formServiceFee}
                    onChange={(e) => setFormServiceFee(e.target.value)}
                    placeholder="مثال: ۳,۰۰۰ درهم یا رایگان"
                    className="w-full rounded-xl border border-white/10 bg-[#0f1e37] px-3 py-2.5 text-xs text-white placeholder-white/30 outline-none focus:border-gold"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-extrabold text-white/80">هزینه دولتی (Government Fees)</label>
                  <input
                    type="text"
                    value={formGovFees}
                    onChange={(e) => setFormGovFees(e.target.value)}
                    placeholder="مثال: از ۱۲,۰۰۰ درهم"
                    className="w-full rounded-xl border border-white/10 bg-[#0f1e37] px-3 py-2.5 text-xs text-white placeholder-white/30 outline-none focus:border-gold"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-extrabold text-white/80">زمان کاری (Working Days)</label>
                  <input
                    type="text"
                    value={formWorkingDays}
                    onChange={(e) => setFormWorkingDays(e.target.value)}
                    placeholder="مثال: ۵ روز کاری"
                    className="w-full rounded-xl border border-white/10 bg-[#0f1e37] px-3 py-2.5 text-xs text-white placeholder-white/30 outline-none focus:border-gold"
                  />
                </div>
              </div>
            </div>

            {/* Card 5: Text Translations & Content Tabs */}
            <div className="rounded-3xl border border-white/10 bg-[#0b172a] p-6 shadow-xl space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-white/10 pb-3 gap-3">
                <h3 className="text-[11px] font-black text-white flex items-center gap-2">
                  <Languages className="h-4.5 w-4.5 text-gold" />
                  <span>محتوای متنی و ترجمه اختصاصی</span>
                </h3>
                
                {/* Visual Languages selection tabs */}
                <div className="flex gap-1.5 bg-[#0f1e37] p-1 rounded-xl border border-white/10 self-start sm:self-center">
                  {([
                    { key: 'fa', label: 'فارسی (FA)' },
                    { key: 'en', label: 'English (EN)' },
                    { key: 'ar', label: 'العربية (AR)' }
                  ] as const).map(lang => {
                    const isActive = editorLanguageTab === lang.key;
                    return (
                      <button
                        key={lang.key}
                        type="button"
                        onClick={() => setEditorLanguageTab(lang.key)}
                        className={`px-3 py-1.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                          isActive 
                            ? 'bg-gold text-[#0f1e37] font-black shadow-xs' 
                            : 'text-white/60 hover:text-white hover:bg-white/5'
                        }`}
                      >
                        {lang.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dynamic Content Panel per language */}
              <div className="space-y-5">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-extrabold text-white flex items-center gap-1">
                    <span>عنوان خدمت به زبان</span>
                    <span className="text-gold font-black">
                      {editorLanguageTab === 'fa' ? 'فارسی' : editorLanguageTab === 'en' ? 'انگلیسی' : 'عربی'}
                    </span>
                    <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={langData[editorLanguageTab].title}
                    onChange={(e) => {
                      const updated = { ...langData };
                      updated[editorLanguageTab].title = e.target.value;
                      setLangData(updated);
                    }}
                    placeholder={`ثبت شرکت در سرزمین اصلی (Mainland)...`}
                    className={`w-full rounded-xl border border-white/10 bg-[#0f1e37] px-4 py-2.5 text-xs text-white placeholder-white/30 font-semibold outline-none focus:border-gold ${editorLanguageTab === 'en' ? 'text-left font-sans' : 'text-right'}`}
                    dir={editorLanguageTab === 'en' ? 'ltr' : 'rtl'}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-extrabold text-white flex items-center gap-1">
                    <span>توضیحات تفصیلی به زبان</span>
                    <span className="text-gold font-black">
                      {editorLanguageTab === 'fa' ? 'فارسی' : editorLanguageTab === 'en' ? 'انگلیسی' : 'عربی'}
                    </span>
                  </label>
                  <textarea
                    rows={5}
                    value={langData[editorLanguageTab].description}
                    onChange={(e) => {
                      const updated = { ...langData };
                      updated[editorLanguageTab].description = e.target.value;
                      setLangData(updated);
                    }}
                    placeholder={`توضیحات کامل شرایط، مزایا و مراحل انجام این خدمت را بنویسید...`}
                    className={`w-full rounded-xl border border-white/10 bg-[#0f1e37] px-4 py-2.5 text-xs text-white placeholder-white/30 outline-none focus:border-gold leading-relaxed ${editorLanguageTab === 'en' ? 'text-left font-sans' : 'text-right'}`}
                    dir={editorLanguageTab === 'en' ? 'ltr' : 'rtl'}
                  />
                </div>

                {/* Requirements list */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <label className="text-[10px] font-extrabold text-white flex items-center gap-1.5">
                      <span>مدارک و پیش‌نیازهای لازم (به زبان {editorLanguageTab === 'fa' ? 'فارسی' : editorLanguageTab === 'en' ? 'انگلیسی' : 'عربی'})</span>
                    </label>
                    
                    <button
                      type="button"
                      onClick={() => addRequirementRow(editorLanguageTab)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 text-gold text-[10px] font-black transition-all cursor-pointer border border-gold/30"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>افزودن سطر مدارک</span>
                    </button>
                  </div>

                  <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
                    {langData[editorLanguageTab].requirements.map((req, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <span className="text-[10px] font-bold text-white/40 w-4 shrink-0 text-center">{idx + 1}.</span>
                        <input
                          type="text"
                          value={req}
                          onChange={(e) => handleRequirementChange(editorLanguageTab, idx, e.target.value)}
                          placeholder={`مدرک یا فیلد مورد نیاز شماره ${idx + 1}...`}
                          className={`flex-1 rounded-xl border border-white/10 bg-[#0f1e37] px-3 py-2 text-xs text-white placeholder-white/30 outline-none focus:border-gold ${editorLanguageTab === 'en' ? 'text-left font-sans' : 'text-right'}`}
                          dir={editorLanguageTab === 'en' ? 'ltr' : 'rtl'}
                        />
                        <button
                          type="button"
                          onClick={() => removeRequirementRow(editorLanguageTab, idx)}
                          className="flex h-8.5 w-8.5 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/15 text-red-400 hover:bg-red-500/25 transition-all cursor-pointer shrink-0"
                          title="حذف سطر"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

              </div>
            </div>

            {/* Action Footer */}
            <div className="flex items-center justify-between bg-[#0b172a] rounded-3xl border border-white/10 p-5 shadow-xl">
              <button
                type="button"
                onClick={() => setIsEditorOpen(false)}
                className="rounded-xl border border-white/10 bg-[#0f1e37] px-6 py-2.5 text-xs font-bold text-white/70 hover:bg-white/10 hover:text-white cursor-pointer transition-all"
              >
                انصراف و بازگشت
              </button>
              
              <button
                type="submit"
                disabled={loading}
                className="flex items-center gap-1.5 rounded-xl bg-gold px-8 py-3 text-xs font-black text-[#0f1e37] hover:brightness-110 shadow-md active:scale-98 disabled:opacity-50 cursor-pointer transition-all"
              >
                {loading ? (
                  <div className="h-4.5 w-4.5 animate-spin rounded-full border-2 border-[#0f1e37] border-t-transparent"></div>
                ) : (
                  <>
                    <Save className="h-4.5 w-4.5" />
                    ذخیره و ثبت نهایی خدمت
                  </>
                )}
              </button>
            </div>

          </div>

        </form>
      </div>
    );
  };

  // --- 5. COMPONENT MAIN RENDER ---
  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#07111f] font-sans text-right text-white" dir="rtl">
      <Toaster position="top-center" toastOptions={{ style: { fontFamily: 'inherit' } }} />
      <ConfirmDialogHost />

      {/* Case Workflow & Task Management Modal */}
      <AnimatePresence>
        {selectedCaseRequest && (
          <CaseModal
            key={selectedCaseRequest.id}
            canManage={currentUser?.role === 'superadmin' || currentUser?.allowedScreens.includes('requests')}
            request={selectedCaseRequest}
            inChat={activeScreen === 'whatsapp'}
            onChat={() => openCustomerChat(selectedCaseRequest)}
            onClose={() => setSelectedCaseRequest(null)}
            onUpdateSuccess={handleCaseUpdateSuccess}
          />
        )}
      </AnimatePresence>

      {/* New Request Modal */}
      <AnimatePresence>
        {isNewRequestModalOpen && (
          <NewRequestModal
            contact={contact}
            onClose={() => { setContact(undefined); setIsNewRequestModalOpen(false); }}
            onSuccess={() => {
              fetchRequests();
              toast.success('درخواست جدید با موفقیت ثبت شد');
            }}
            servicesList={db?.fa ? db.fa.map(s => s.title) : []}
          />
        )}
      </AnimatePresence>

      {/* Main Responsive Grid Layout */}
      <div className="flex min-h-dvh w-full max-w-full overflow-x-hidden">

        {/* DESKTOP SIDEBAR PANEL */}
        <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:right-0 lg:top-0 lg:h-dvh lg:z-20 border-l border-white/10 bg-[#0b172a] shadow-2xl">
          {renderSidebar()}
        </aside>

        {/* MOBILE SLIDING DRAWER NAVIGATION */}
        <AnimatePresence>
          {isMobileMenuOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsMobileMenuOpen(false)}
                className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm lg:hidden"
              />
              <motion.aside
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                className="fixed top-0 right-0 bottom-0 z-50 w-64 shadow-2xl lg:hidden border-l border-white/10 bg-[#0b172a]"
              >
                {renderSidebar()}
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        {/* MAIN DISPLAY AREA */}
        <div className="flex-1 min-w-0 w-full max-w-full lg:mr-64 min-h-dvh flex flex-col bg-[#07111f] overflow-x-hidden">
          
          {/* MOBILE ONLY TOP HEADER */}
          <header className="lg:hidden sticky top-0 z-30 w-full border-b border-white/10 bg-[#0b172a]/90 backdrop-blur-md px-4 py-3 flex items-center justify-between">
            <button
              onClick={() => setIsMobileMenuOpen(true)}
              className="p-2 rounded-xl border border-white/10 bg-white/5 text-white hover:bg-white/10 transition-colors shadow-sm cursor-pointer"
            >
              <Menu className="h-5.5 w-5.5" />
            </button>

            <div className="flex flex-col items-end select-none">
              <h1 className="text-[13px] font-black text-white leading-none">پنل مدیریت</h1>
              <span className="text-[9px] font-bold text-gold tracking-wide mt-1.5">ابوآرسام</span>
            </div>
          </header>

          {/* DESKTOP BRAND BANNER */}
          <header className="hidden md:block w-full border-b border-white/10 bg-[#0b172a]/80 py-4.5 px-6 select-none backdrop-blur-md">
            <div className="max-w-[1650px] mx-auto w-full flex items-center justify-between">
              <div>
                <h1 className="text-base font-extrabold text-white leading-none">
                  {activeScreen === 'services' ? 'مدیریت خدمات' : activeScreen === 'requests' ? (officeView==='alerts'?'هشدارها':officeView==='invoices'?'صورتحساب‌های دفتر':'درخواست‌های ارسالی و تسک‌های ادامه‌دار') : activeScreen === 'qms' ? 'مدیریت صف نوبت‌دهی (QMS)' : activeScreen === 'customers' ? 'مدیریت مشتریان (CRM)' : activeScreen === 'whatsapp' ? 'صندوق واتس‌اپ' : activeScreen === 'access' ? 'مدیریت دسترسی‌ها' : activeScreen === 'settings' ? 'تنظیمات' : activeScreen === 'reports' ? 'گزارشات مالی' : 'مدیریت خودروها'}
                </h1>
                <p className="text-[10px] text-white/50 mt-1.5 font-bold">
                  {activeScreen === 'services' ? 'ایجاد، ویرایش، حذف و تنظیم خدمات فعال وب‌سایت' : activeScreen === 'requests' ? (officeView==='invoices'?'هزینه خدمات، واریزی‌ها و مانده هر پرونده به ریال عمان':'مدیریت پرونده‌ها، سوابق پیگیری و آپلود مدارک') : activeScreen === 'qms' ? 'مدیریت پویای نوبت‌های کیوسک و حضوری' : activeScreen === 'customers' ? 'لیست پرونده‌ها، سوابق و مدارک مشتریان' : activeScreen === 'whatsapp' ? 'پیام‌ها، ویس‌ها و فایل‌های واتس‌اپ دفتر، برای هر مشتری یک پرونده' : activeScreen === 'access' ? 'تعریف کاربران همکار و تعیین بخش‌های مجاز برای هر کدام' : activeScreen === 'settings' ? 'امضای شرکت، لیست سیاه شماره‌ها و اتصال واتس‌اپ دفتر' : activeScreen === 'reports' ? 'گزارش درآمد و هزینه به تفکیک خودرو و نوع، با خروجی اکسل' : 'تعریف ناوگان، تقویم اشغال خودروها، قراردادها و حسابداری مالی اجاره'}
                </p>
              </div>
              
              <div className="text-[10px] text-gold font-bold tracking-widest bg-gold/10 px-3.5 py-1.5 rounded-full border border-gold/30">
                ABU ARSAM SERVICES
              </div>
            </div>
          </header>

          {/* Dynamic Content Panel */}
          <main className="flex-1 px-3 py-4 md:px-6 w-full min-w-0">
            <div className="max-w-[1650px] mx-auto w-full min-w-0">
              {isEditorOpen ? (
                renderServiceEditor()
              ) : activeScreen === 'services' ? (
                renderServicesScreen()
              ) : requestsError && ['requests', 'customers'].includes(activeScreen) ? (
                <button type="button" className="rounded-xl p-4 text-gold" onClick={fetchRequests}>دریافت پرونده‌ها ناموفق بود · تلاش مجدد</button>
              ) : activeScreen === 'requests' ? (
                renderRequestsScreen()
              ) : activeScreen === 'qms' ? (
                <QMSScreen />
              ) : activeScreen === 'customers' ? (
                <CustomersScreen requests={requests} onCase={setSelectedCaseRequest} onNew={startWhatsAppCase} onBlacklistChange={fetchRequests} />
              ) : activeScreen === 'whatsapp' ? (
                currentUser && <WhatsAppScreen openAlerts={currentUser.role==='superadmin'?()=>{if(changeActiveScreen('requests'))setOfficeView('alerts')}:undefined} initialChat={chatTarget} refreshCases={fetchRequests} retryCases={requestsError ? fetchRequests : undefined} requests={requestsError ? null : requests} onCase={setSelectedCaseRequest} onNew={startWhatsAppCase} key={currentUser.email} reader={currentUser.email} onBlacklistChange={fetchRequests} />
              ) : activeScreen === 'access' && currentUser?.role === 'superadmin' ? (
                <AccessScreen />
              ) : activeScreen === 'settings' && currentUser?.role === 'superadmin' ? (
                <SettingsScreen onBlacklistChange={fetchRequests} />
              ) : activeScreen === 'reports' && (!currentUser?.allowedScreens || currentUser.allowedScreens.includes('cars')) ? (
                <ReportsScreen />
              ) : (
                <CarsScreen initialTab={carSubTab} onTabChange={setCarSubTab} canDeleteContracts={currentUser?.role === 'superadmin'} />
              )}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}

function ChevronLeft(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={2.5}
      stroke="currentColor"
      className={props.className}
      style={{ width: '1em', height: '1em' }}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
    </svg>
  );
}
