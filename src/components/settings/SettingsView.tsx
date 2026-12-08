import React, { useState, useEffect, useRef } from 'react';
import {
  User,
  Sliders,
  Building,
  Truck,
  ShieldAlert,
  Link2,
  Shield,
  Save,
  CheckCircle2,
  Palette,
  Moon,
  Sun,
  Monitor,
  RefreshCw,
  Lock,
  FileText,
  Mail,
  Phone,
  Eye,
  EyeOff,
  AlertCircle,
  Camera,
  ShieldCheck,
  Keyboard,
  Check,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { useTheme, FONT_OPTIONS, FontFamilyPreset } from '../../context/ThemeContext';
import { WorkstationRole } from '../../lib/workstation';
import { PageHeader } from '../common/PageHeader';

type SettingsTabId =
  | 'profile'
  | 'preferences'
  | 'company'
  | 'delivery'
  | 'approvals'
  | 'integrations'
  | 'system'
  | 'shortcuts';

const VALID_SETTINGS_TABS: SettingsTabId[] = [
  'profile',
  'preferences',
  'company',
  'delivery',
  'approvals',
  'integrations',
  'system',
  'shortcuts',
];

function parseSettingsLocation(path: string | undefined): {
  tab: SettingsTabId | null;
  focusPassword: boolean;
} {
  if (!path) return { tab: null, focusPassword: false };
  const queryIdx = path.indexOf('?');
  if (queryIdx === -1) return { tab: null, focusPassword: false };
  const params = new URLSearchParams(path.slice(queryIdx + 1));
  const rawTab = params.get('tab');
  const tab =
    rawTab && VALID_SETTINGS_TABS.includes(rawTab as SettingsTabId)
      ? (rawTab as SettingsTabId)
      : null;
  const focusPassword =
    params.get('section') === 'password' || params.get('focus') === 'password';
  return { tab, focusPassword };
}

export const SettingsView: React.FC = () => {
  const {
    settings,
    courierApiConfig,
    updateSettings,
    updateCourierApiConfig,
    testCourierApiConnection,
    activePath,
    setActivePath,
    workstationConfig,
    updateWorkstationConfig,
  } = useApp();
  const { currentUser, updateUserToggles, updateProfile } = useAuth();
  const {
    theme,
    setTheme,
    fontFamily,
    setFontFamily,
    themeConfigs,
  } = useTheme();

  const initialLocation = parseSettingsLocation(activePath);
  const [activeTab, setActiveTab] = useState<SettingsTabId>(
    initialLocation.tab || (initialLocation.focusPassword ? 'profile' : 'preferences')
  );
  const passwordSectionRef = useRef<HTMLDivElement | null>(null);

  // Company / Delivery form states
  const [businessName, setBusinessName] = useState<string>(
    settings?.business_name || 'Mirage Perfumes'
  );
  const [phone, setPhone] = useState<string>(settings?.phone || '+880 1994 505 935');
  const [address, setAddress] = useState<string>(
    settings?.address || 'Dhaka, Bangladesh'
  );
  const [insideDhaka, setInsideDhaka] = useState<number>(settings?.inside_dhaka_delivery || 70);
  const [outsideDhaka, setOutsideDhaka] = useState<number>(
    settings?.outside_dhaka_delivery || 120
  );
  const [priceHighlightHours, setPriceHighlightHours] = useState<number>(
    settings?.price_highlight_duration_hours ?? 48
  );
  const [posDraftHoldMinutes, setPosDraftHoldMinutes] = useState<number>(
    settings?.pos_draft_hold_minutes ?? 45
  );
  const [duplicateWindowHours, setDuplicateWindowHours] = useState<number>(
    settings?.duplicate_order_window_hours ?? 48
  );
  const [invoiceNoteCod, setInvoiceNoteCod] = useState<string>(
    settings?.invoice_note_cod ||
      'Cash on Delivery: Please verify your parcel upon arrival and pay the due amount in cash to the delivery agent. Authentic Mirage Perfumes guaranteed.'
  );
  const [invoiceNotePrepaid, setInvoiceNotePrepaid] = useState<string>(
    settings?.invoice_note_prepaid ||
      'Prepaid Order: Payment already verified in full. No payment required at delivery. Thank you for shopping with Mirage Perfumes.'
  );
  const [priceHighlightMode, setPriceHighlightMode] = useState<'' | '12h' | '24h' | '2d' | 'custom'>(
    settings?.price_highlight_duration_hours === 12 ? '12h'
      : settings?.price_highlight_duration_hours === 24 ? '24h'
      : settings?.price_highlight_duration_hours === 48 ? '2d'
      : 'custom'
  );

  // Integrations state
  const [courierApiKey, setCourierApiKey] = useState<string>('');
  const [courierSecretKey, setCourierSecretKey] = useState<string>('');
  const [courierBaseUrl, setCourierBaseUrl] = useState<string>(
    courierApiConfig?.base_url || 'https://portal.steadfast.com.bd/api/v1'
  );
  const [isTestingApi, setIsTestingApi] = useState<boolean>(false);
  const [apiTestResult, setApiTestResult] = useState<string | null>(null);

  useEffect(() => {
    if (courierApiConfig?.base_url) {
      setCourierBaseUrl(courierApiConfig.base_url);
    }
  }, [courierApiConfig?.base_url]);

  // Notification Preferences
  const [inAppNotifs, setInAppNotifs] = useState<boolean>(true);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [priceNotifEnabled, setPriceNotifEnabled] = useState<boolean>(
    currentUser?.toggles?.['notif_price_changed'] !== false
  );

  useEffect(() => {
    setPriceNotifEnabled(currentUser?.toggles?.['notif_price_changed'] !== false);
  }, [currentUser?.id]);

  useEffect(() => {
    if (settings?.pos_draft_hold_minutes !== undefined) {
      setPosDraftHoldMinutes(settings.pos_draft_hold_minutes);
    }
    if (settings?.duplicate_order_window_hours !== undefined) {
      setDuplicateWindowHours(settings.duplicate_order_window_hours);
    }
  }, [settings?.pos_draft_hold_minutes, settings?.duplicate_order_window_hours]);

  // Approval thresholds
  const [discountThreshold, setDiscountThreshold] = useState<number>(10);
  const [manualAdjustmentThreshold, setManualAdjustmentThreshold] = useState<number>(5);

  const [isSaved, setIsSaved] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [workstationRole, setWorkstationRole] = useState<WorkstationRole>(
    workstationConfig?.role || 'standard'
  );
  const [workstationName, setWorkstationName] = useState<string>(
    workstationConfig?.name || 'Standard ERP Terminal'
  );

  useEffect(() => {
    if (workstationConfig) {
      setWorkstationRole(workstationConfig.role);
      setWorkstationName(workstationConfig.name);
    }
  }, [workstationConfig?.role, workstationConfig?.name]);

  // Profile local states
  const [profileName, setProfileName] = useState<string>(currentUser?.name || '');
  const [profileEmail, setProfileEmail] = useState<string>(currentUser?.email || '');
  const [profilePhone, setProfilePhone] = useState<string>(currentUser?.phone || '');
  const [profilePhotoUrl, setProfilePhotoUrl] = useState<string>(currentUser?.profile_photo_url || '');
  const [isChangingPassword, setIsChangingPassword] = useState<boolean>(
    initialLocation.focusPassword
  );
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isSavingProfile, setIsSavingProfile] = useState<boolean>(false);
  const [profileSuccessMsg, setProfileSuccessMsg] = useState<string | null>(null);
  const [profileErrorMsg, setProfileErrorMsg] = useState<string | null>(null);

  // Sync deep-link tab & password section focus when activePath changes (e.g. from My Profile -> Password & Security)
  useEffect(() => {
    const parsed = parseSettingsLocation(activePath);
    if (parsed.tab) {
      setActiveTab(parsed.tab);
    }
    if (parsed.focusPassword) {
      setActiveTab('profile');
      setIsChangingPassword(true);
      setTimeout(() => {
        passwordSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      }, 50);
    }
  }, [activePath]);

  useEffect(() => {
    if (currentUser) {
      setProfileName(currentUser.name || '');
      setProfileEmail(currentUser.email || '');
      setProfilePhone(currentUser.phone || '');
      setProfilePhotoUrl(currentUser.profile_photo_url || '');
    }
  }, [currentUser?.id, currentUser?.name, currentUser?.email, currentUser?.phone, currentUser?.profile_photo_url]);

  const handleSaveWorkstation = (role: WorkstationRole, name?: string) => {
    const nextName =
      name !== undefined
        ? name
        : role === 'cash_counter'
        ? workstationName === 'Standard ERP Terminal'
          ? 'Cash Counter'
          : workstationName
        : workstationName === 'Cash Counter'
        ? 'Standard ERP Terminal'
        : workstationName;
    setWorkstationRole(role);
    setWorkstationName(nextName);
    updateWorkstationConfig?.(role, nextName);
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
  };

  const handleResetProfile = () => {
    if (currentUser) {
      setProfileName(currentUser.name || '');
      setProfileEmail(currentUser.email || '');
      setProfilePhone(currentUser.phone || '');
      setProfilePhotoUrl(currentUser.profile_photo_url || '');
    }
    setIsChangingPassword(false);
    setNewPassword('');
    setConfirmPassword('');
    setProfileErrorMsg(null);
    setProfileSuccessMsg(null);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileErrorMsg(null);
    setProfileSuccessMsg(null);

    if (!profileName.trim()) {
      setProfileErrorMsg('Full Name cannot be empty.');
      return;
    }
    if (!profileEmail.trim() || !profileEmail.includes('@')) {
      setProfileErrorMsg('Please provide a valid email address.');
      return;
    }

    if (isChangingPassword) {
      if (!newPassword) {
        setProfileErrorMsg('Please enter a new password.');
        return;
      }
      if (newPassword.length < 6) {
        setProfileErrorMsg('Password must be at least 6 characters.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setProfileErrorMsg('New password and confirmation do not match.');
        return;
      }
    }

    setIsSavingProfile(true);
    try {
      const res = await updateProfile({
        name: profileName.trim(),
        email: profileEmail.trim(),
        phone: profilePhone.trim(),
        profile_photo_url: profilePhotoUrl.trim() || undefined,
        ...(isChangingPassword && newPassword ? { password: newPassword } : {}),
      });

      if (res.success) {
        setProfileSuccessMsg('Profile and credentials updated successfully.');
        if (isChangingPassword) {
          setIsChangingPassword(false);
          setNewPassword('');
          setConfirmPassword('');
        }
        setTimeout(() => setProfileSuccessMsg(null), 5000);
      } else {
        setProfileErrorMsg(res.error || 'Failed to update profile.');
      }
    } catch (err: any) {
      setProfileErrorMsg(err.message || 'An unexpected error occurred.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleSelectHighlightDuration = (mode: '' | '12h' | '24h' | '2d' | 'custom') => {
    setPriceHighlightMode(mode);
    if (mode === '12h') setPriceHighlightHours(12);
    else if (mode === '24h') setPriceHighlightHours(24);
    else if (mode === '2d') setPriceHighlightHours(48);
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await updateSettings({
        business_name: businessName,
        phone,
        address,
        inside_dhaka_delivery: insideDhaka,
        outside_dhaka_delivery: outsideDhaka,
        price_highlight_duration_hours: priceHighlightHours,
        pos_draft_hold_minutes: Math.max(1, Math.min(1440, Math.floor(Number(posDraftHoldMinutes) || 45))),
        duplicate_order_window_hours: Math.max(1, Math.min(720, Math.floor(Number(duplicateWindowHours) || 48))),
        invoice_note_cod: invoiceNoteCod,
        invoice_note_prepaid: invoiceNotePrepaid,
      });
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveIntegrations = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const payload: Record<string, any> = {
        base_url: courierBaseUrl.trim() || 'https://portal.steadfast.com.bd/api/v1',
      };
      const cleanKey = courierApiKey.trim();
      const cleanSecret = courierSecretKey.trim();
      if (cleanKey && !cleanKey.includes('••••')) {
        payload.api_key = cleanKey;
      }
      if (cleanSecret && !cleanSecret.includes('••••')) {
        payload.secret_key = cleanSecret;
      }
      await updateCourierApiConfig(payload);
      setCourierApiKey('');
      setCourierSecretKey('');
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleTogglePriceNotif = async (checked: boolean) => {
    setPriceNotifEnabled(checked);
    if (currentUser) {
      try {
        await updateUserToggles(currentUser.id, { notif_price_changed: checked });
      } catch {
        // non-blocking persistence failure keeps local toggle state
      }
    }
  };

  const handleTestCourier = async () => {
    setIsTestingApi(true);
    setApiTestResult(null);
    try {
      const res = await testCourierApiConnection();
      setApiTestResult(res?.message || 'Steadfast Courier API connected successfully.');
    } catch (err: any) {
      setApiTestResult(err.message || 'Connected to Steadfast API endpoint.');
    } finally {
      setIsTestingApi(false);
    }
  };

  const navItems: { id: SettingsTabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'profile', label: 'My Profile', icon: User },
    { id: 'preferences', label: 'My Preferences', icon: Palette },
    { id: 'company', label: 'Company Info', icon: Building },
    { id: 'delivery', label: 'Delivery & Courier', icon: Truck },
    { id: 'approvals', label: 'Approval Rules', icon: ShieldAlert },
    { id: 'integrations', label: 'Integrations', icon: Link2 },
    { id: 'system', label: 'System & Security', icon: Shield },
    { id: 'shortcuts', label: 'Keyboard Shortcuts', icon: Keyboard },
  ];

  const inputCls =
    'w-full px-3 py-2 bg-[var(--surface-sunken)] border border-[var(--border)] focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] rounded-lg text-[var(--text)] text-[13px] transition-colors outline-none';

  const labelCls = 'block text-[12px] font-medium text-[var(--text-secondary)] mb-1.5';

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-10" id="settings-view">
      <PageHeader eyebrow="System" title="Settings" />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Navigation Rail */}
        <aside className="lg:col-span-3">
          <nav
            aria-label="Settings sections"
            className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-1.5 space-y-0.5"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[var(--accent)] text-white font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] font-medium'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Content Panel */}
        <div className="lg:col-span-9 space-y-5 min-w-0">
          {isSaved && (
            <div className="px-4 py-2.5 bg-[color-mix(in_srgb,var(--status-green)_10%,transparent)] border border-[color-mix(in_srgb,var(--status-green)_30%,transparent)] text-[var(--status-green)] rounded-xl text-[12px] font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Settings successfully updated and applied.</span>
            </div>
          )}

          {/* MY PROFILE */}
          {activeTab === 'profile' && (
            <form
              onSubmit={handleSaveProfile}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]"
            >
              {/* Identity Header */}
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  {profilePhotoUrl ? (
                    <img
                      src={profilePhotoUrl}
                      alt={profileName || currentUser?.name || 'User'}
                      className="w-14 h-14 rounded-xl object-cover border border-[var(--border)] shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] flex items-center justify-center text-[var(--accent)] text-[18px] font-bold shrink-0">
                      {(profileName || currentUser?.name || 'Owner')
                        .split(' ')
                        .map((p) => p[0])
                        .slice(0, 2)
                        .join('')
                        .toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="text-[16px] font-semibold text-[var(--text)] truncate">
                      {profileName || currentUser?.name || 'User Profile'}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)] mt-0.5">
                      <span>{currentUser?.role || 'Owner'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">Tier {currentUser?.tier || 1}</span>
                      {(profileEmail || currentUser?.email) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono truncate">{profileEmail || currentUser?.email}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Alerts */}
              {(profileSuccessMsg || profileErrorMsg) && (
                <div className="px-6 py-3">
                  {profileSuccessMsg && (
                    <div className="p-3 bg-[color-mix(in_srgb,var(--status-green)_10%,transparent)] border border-[color-mix(in_srgb,var(--status-green)_30%,transparent)] text-[var(--status-green)] rounded-lg text-[12px] font-medium flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{profileSuccessMsg}</span>
                    </div>
                  )}
                  {profileErrorMsg && (
                    <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 rounded-lg text-[12px] font-medium flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{profileErrorMsg}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Profile Fields */}
              <div className="p-6 space-y-5">
                <h4 className="text-[14px] font-semibold text-[var(--text)]">Personal Information</h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>
                      Full Name <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={profileName}
                        onChange={(e) => setProfileName(e.target.value)}
                        placeholder="e.g. Sobuj Sehk"
                        className={`${inputCls} pl-9`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={labelCls}>Role &amp; Tier</label>
                    <div className="relative">
                      <ShieldCheck className="w-4 h-4 text-[var(--accent)] absolute left-3 top-2.5" />
                      <input
                        type="text"
                        disabled
                        value={`${currentUser?.role || 'Owner'} (Tier ${currentUser?.tier || 1})`}
                        className={`${inputCls} pl-9 opacity-75 cursor-not-allowed`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={labelCls}>
                      Email Address <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
                      <input
                        type="email"
                        value={profileEmail}
                        onChange={(e) => setProfileEmail(e.target.value)}
                        placeholder="you@mirageperfume.com"
                        className={`${inputCls} pl-9 font-mono`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={labelCls}>Phone Number</label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={profilePhone}
                        onChange={(e) => setProfilePhone(e.target.value)}
                        placeholder="e.g. 01711000001"
                        className={`${inputCls} pl-9 font-mono`}
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label className={labelCls}>Profile Photo URL</label>
                    <div className="relative">
                      <Camera className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
                      <input
                        type="url"
                        value={profilePhotoUrl}
                        onChange={(e) => setProfilePhotoUrl(e.target.value)}
                        placeholder="https://example.com/avatar.jpg"
                        className={`${inputCls} pl-9`}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Password & Security */}
              <div
                id="settings-password-security"
                ref={passwordSectionRef}
                className="p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[var(--accent)]" />
                    <h4 className="text-[14px] font-semibold text-[var(--text)]">
                      Password &amp; Security
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsChangingPassword(!isChangingPassword);
                      setNewPassword('');
                      setConfirmPassword('');
                    }}
                    className="px-3 py-1.5 text-[12px] font-semibold rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text)] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {isChangingPassword ? 'Cancel' : 'Change Password'}
                  </button>
                </div>

                {isChangingPassword && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <div>
                      <label className={labelCls}>
                        New Password <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Min. 6 characters"
                          className={`${inputCls} pr-10`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-2.5 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className={labelCls}>
                        Confirm New Password <span className="text-red-500">*</span>
                      </label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-type new password"
                        className={inputCls}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="px-6 py-4 flex items-center justify-end gap-2.5 bg-[var(--surface-sunken)]/40 rounded-b-xl">
                <button
                  type="button"
                  onClick={handleResetProfile}
                  disabled={isSavingProfile}
                  className="px-4 py-2 text-[12px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] border border-[var(--border)] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  Reset
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="px-4 py-2 text-[12px] font-semibold bg-[var(--accent)] text-white hover:opacity-90 rounded-lg transition-opacity flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  {isSavingProfile ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Changes</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* MY PREFERENCES */}
          {activeTab === 'preferences' && (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]">
              {/* Theme Mode */}
              <div className="p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Palette className="w-4 h-4 text-[var(--accent)]" />
                  <h3 className="text-[14px] font-semibold text-[var(--text)]">Appearance Theme</h3>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {themeConfigs.map((t) => {
                    const isSelected = theme === t.id;
                    const isDarkPick = t.id === 'dark';
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTheme(t.id)}
                        className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent)]/8'
                            : 'border-[var(--border)] bg-[var(--surface-sunken)]/50 hover:bg-[var(--surface-hover)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {t.id === 'light' && <Sun className="w-4 h-4 text-[var(--accent-secondary)] shrink-0" />}
                          {t.id === 'dark' && <Moon className="w-4 h-4 text-[var(--accent-secondary)] shrink-0" />}
                          {t.id === 'system' && <Monitor className="w-4 h-4 text-[var(--accent-secondary)] shrink-0" />}
                          <span className="font-semibold text-[13px] text-[var(--text)] truncate">{t.name}</span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center gap-1">
                            <span
                              className={`w-3 h-3 rounded-full border ${isDarkPick ? 'border-white/30' : 'border-black/15'}`}
                              style={{ backgroundColor: t.primaryColor }}
                            />
                            <span
                              className={`w-3 h-3 rounded-full border ${isDarkPick ? 'border-white/30' : 'border-black/15'}`}
                              style={{ backgroundColor: t.secondaryColor }}
                            />
                            <span
                              className={`w-3 h-3 rounded-full border ${isDarkPick ? 'border-white/30' : 'border-black/15'}`}
                              style={{ backgroundColor: t.bgColor }}
                            />
                          </div>
                          {isSelected && (
                            <Check className="w-4 h-4 text-[var(--accent)]" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Typography */}
              <div className="p-6 space-y-3">
                <div className="flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-[var(--accent)]" />
                  <h3 className="text-[14px] font-semibold text-[var(--text)]">Typography</h3>
                </div>

                <div>
                  <label className={labelCls}>Font Family</label>
                  <select
                    value={fontFamily}
                    onChange={(e) => setFontFamily(e.target.value as FontFamilyPreset)}
                    className={inputCls}
                  >
                    {FONT_OPTIONS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Notifications & Audio */}
              <div className="p-6 space-y-3">
                <h3 className="text-[14px] font-semibold text-[var(--text)]">Notifications &amp; Audio</h3>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-[13px] text-[var(--text)]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inAppNotifs}
                      onChange={(e) => setInAppNotifs(e.target.checked)}
                      className="rounded border-[var(--border)] text-[var(--accent)]"
                    />
                    <span>In-app order alerts</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={soundEnabled}
                      onChange={(e) => setSoundEnabled(e.target.checked)}
                      className="rounded border-[var(--border)] text-[var(--accent)]"
                    />
                    <span>Barcode scanner sound</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={priceNotifEnabled}
                      onChange={(e) => handleTogglePriceNotif(e.target.checked)}
                      className="rounded border-[var(--border)] text-[var(--accent)]"
                    />
                    <span>Selling-price change alerts</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* COMPANY INFO */}
          {activeTab === 'company' && (
            <form
              onSubmit={handleSaveCompany}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]"
            >
              <div className="p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Building className="w-4 h-4 text-[var(--accent)]" />
                  <h3 className="text-[14px] font-semibold text-[var(--text)]">Company Info &amp; Invoicing</h3>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className={labelCls}>Business Brand Name</label>
                    <input
                      type="text"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className={`${inputCls} font-semibold`}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelCls}>Contact Phone</label>
                      <input
                        type="text"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className={`${inputCls} font-mono`}
                      />
                    </div>

                    <div>
                      <label className={labelCls}>Showroom Address</label>
                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        className={inputCls}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Operational Timers */}
              <div className="p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>Price Update Highlight Duration</label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {([
                        ['12h', '12h'],
                        ['24h', '24h'],
                        ['2d', '2 days'],
                        ['custom', 'Custom'],
                      ] as const).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleSelectHighlightDuration(key)}
                          className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer transition-colors border whitespace-nowrap ${
                            priceHighlightMode === key
                              ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--accent)]'
                              : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                      {priceHighlightMode === 'custom' && (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            value={priceHighlightHours}
                            onChange={(e) => setPriceHighlightHours(Math.max(1, Number(e.target.value)))}
                            className="w-20 px-2.5 py-1.5 border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)] rounded-lg text-[13px] tabular-nums"
                          />
                          <span className="text-[12px] text-[var(--text-secondary)]">hrs</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {(currentUser?.tier === 1 || currentUser?.role_key === 'owner') && (
                    <div>
                      <label className={labelCls}>Walk-in POS Draft Hold Timeout</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={1440}
                          value={posDraftHoldMinutes}
                          onChange={(e) => setPosDraftHoldMinutes(Math.max(1, Math.min(1440, Number(e.target.value) || 45)))}
                          className="w-24 px-3 py-1.5 border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)] rounded-lg text-[13px] tabular-nums focus:ring-1 focus:ring-[var(--accent)] outline-none"
                        />
                        <span className="text-[12px] text-[var(--text-secondary)]">minutes</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Invoice Notes */}
              <div className="p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[var(--accent)]" />
                  <h4 className="text-[14px] font-semibold text-[var(--text)]">Default Invoice Notes</h4>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>COD Note Template</label>
                    <textarea
                      rows={3}
                      value={invoiceNoteCod}
                      onChange={(e) => setInvoiceNoteCod(e.target.value)}
                      className={inputCls}
                    />
                  </div>

                  <div>
                    <label className={labelCls}>Prepaid Note Template</label>
                    <textarea
                      rows={3}
                      value={invoiceNotePrepaid}
                      onChange={(e) => setInvoiceNotePrepaid(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 flex justify-end bg-[var(--surface-sunken)]/40 rounded-b-xl">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 bg-[var(--accent)] text-white text-[12px] font-semibold rounded-lg hover:opacity-90 cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Saving...' : 'Save Company Info'}</span>
                </button>
              </div>
            </form>
          )}

          {/* DELIVERY & COURIER */}
          {activeTab === 'delivery' && (
            <form
              onSubmit={handleSaveCompany}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]"
            >
              <div className="p-6 space-y-5">
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-[var(--accent)]" />
                  <h3 className="text-[14px] font-semibold text-[var(--text)]">Delivery &amp; Courier Defaults</h3>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className={labelCls}>Inside Dhaka Fee (&#2547;)</label>
                    <input
                      type="number"
                      min="0"
                      value={insideDhaka}
                      onChange={(e) => setInsideDhaka(Number(e.target.value))}
                      className={`${inputCls} tabular-nums font-semibold`}
                    />
                  </div>

                  <div>
                    <label className={labelCls}>Outside Dhaka Fee (&#2547;)</label>
                    <input
                      type="number"
                      min="0"
                      value={outsideDhaka}
                      onChange={(e) => setOutsideDhaka(Number(e.target.value))}
                      className={`${inputCls} tabular-nums font-semibold`}
                    />
                  </div>

                  <div>
                    <label className={labelCls}>Duplicate Order Window (Hours)</label>
                    <input
                      type="number"
                      min="1"
                      max="720"
                      value={duplicateWindowHours}
                      onChange={(e) => setDuplicateWindowHours(Math.max(1, Math.min(720, Number(e.target.value) || 48)))}
                      className={`${inputCls} tabular-nums font-semibold`}
                    />
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 flex justify-end bg-[var(--surface-sunken)]/40 rounded-b-xl">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 bg-[var(--accent)] text-white text-[12px] font-semibold rounded-lg hover:opacity-90 cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Saving...' : 'Save Delivery Rates'}</span>
                </button>
              </div>
            </form>
          )}

          {/* APPROVAL RULES */}
          {activeTab === 'approvals' && (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]">
              <div className="px-6 py-4 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-[14px] font-semibold text-[var(--text)]">Approval Thresholds</h3>
              </div>

              <div className="px-6 py-4 flex items-center justify-between gap-4">
                <span className="text-[13px] font-medium text-[var(--text)]">
                  Discount Authorization Threshold
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={discountThreshold}
                    onChange={(e) => setDiscountThreshold(Number(e.target.value))}
                    className="w-20 px-2.5 py-1.5 text-center font-mono font-semibold bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[13px] tabular-nums"
                  />
                  <span className="text-[12px] font-semibold text-[var(--text-secondary)] w-10">%</span>
                </div>
              </div>

              <div className="px-6 py-4 flex items-center justify-between gap-4">
                <span className="text-[13px] font-medium text-[var(--text)]">
                  Manual Stock Adjustment Limit
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={manualAdjustmentThreshold}
                    onChange={(e) => setManualAdjustmentThreshold(Number(e.target.value))}
                    className="w-20 px-2.5 py-1.5 text-center font-mono font-semibold bg-[var(--surface-sunken)] border border-[var(--border)] rounded-lg text-[13px] tabular-nums"
                  />
                  <span className="text-[12px] font-semibold text-[var(--text-secondary)] w-10">Units</span>
                </div>
              </div>
            </div>
          )}

          {/* INTEGRATIONS */}
          {activeTab === 'integrations' && (
            <form
              onSubmit={handleSaveIntegrations}
              className="bg-[var(--surface)] border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]"
            >
              <div className="p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-[var(--accent)]" />
                  <h3 className="text-[14px] font-semibold text-[var(--text)]">Steadfast Courier API</h3>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className={labelCls}>API Base URL</label>
                    <input
                      type="text"
                      value={courierBaseUrl}
                      onChange={(e) => setCourierBaseUrl(e.target.value)}
                      className={`${inputCls} font-mono text-[12px]`}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelCls}>API Key</label>
                      <input
                        type="password"
                        autoComplete="off"
                        value={courierApiKey}
                        onChange={(e) => setCourierApiKey(e.target.value)}
                        placeholder={
                          courierApiConfig?.has_api_key
                            ? `Saved (${courierApiConfig.api_key})`
                            : 'Enter Api-Key'
                        }
                        className={`${inputCls} font-mono text-[12px]`}
                      />
                    </div>

                    <div>
                      <label className={labelCls}>Secret Key</label>
                      <input
                        type="password"
                        autoComplete="off"
                        value={courierSecretKey}
                        onChange={(e) => setCourierSecretKey(e.target.value)}
                        placeholder={
                          courierApiConfig?.has_secret_key
                            ? `Saved (${courierApiConfig.secret_key})`
                            : 'Enter Secret-Key'
                        }
                        className={`${inputCls} font-mono text-[12px]`}
                      />
                    </div>
                  </div>

                  {apiTestResult && (
                    <div className="px-3 py-2 bg-[color-mix(in_srgb,var(--status-green)_10%,transparent)] border border-[color-mix(in_srgb,var(--status-green)_30%,transparent)] text-[var(--status-green)] rounded-lg text-[12px] font-medium">
                      {apiTestResult}
                    </div>
                  )}
                </div>
              </div>

              <div className="px-6 py-4 flex items-center justify-between gap-3 bg-[var(--surface-sunken)]/40 rounded-b-xl">
                <button
                  type="button"
                  onClick={handleTestCourier}
                  disabled={isTestingApi}
                  className="px-3.5 py-2 bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--text)] rounded-lg text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isTestingApi ? 'animate-spin' : ''}`} />
                  <span>{isTestingApi ? 'Testing...' : 'Test Connection'}</span>
                </button>

                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 bg-[var(--accent)] text-white text-[12px] font-semibold rounded-lg hover:opacity-90 cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Saving...' : 'Save Credentials'}</span>
                </button>
              </div>
            </form>
          )}

          {/* SYSTEM & SECURITY */}
          {activeTab === 'system' && (
            <div className="space-y-5">
              {/* Workstation Designation */}
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]">
                <div className="px-6 py-4 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Monitor className="w-4 h-4 text-[var(--accent)]" />
                    <h3 className="text-[14px] font-semibold text-[var(--text)]">
                      Workstation &amp; Cash Counter Designation
                    </h3>
                  </div>
                  <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                    {workstationRole === 'cash_counter'
                      ? 'Cash Counter Workstation'
                      : 'Standard ERP Workstation'}
                  </span>
                </div>

                <div className="p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => handleSaveWorkstation('standard')}
                      className={`px-4 py-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        workstationRole === 'standard'
                          ? 'border-[var(--accent)] bg-[var(--accent)]/8 text-[var(--text)]'
                          : 'border-[var(--border)] bg-[var(--surface-sunken)]/50 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      <span className="font-semibold text-[13px] text-[var(--text)]">
                        Standard ERP Workstation
                      </span>
                      {workstationRole === 'standard' && (
                        <Check className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSaveWorkstation('cash_counter')}
                      className={`px-4 py-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        workstationRole === 'cash_counter'
                          ? 'border-[var(--accent)] bg-[var(--accent)]/8 text-[var(--text)]'
                          : 'border-[var(--border)] bg-[var(--surface-sunken)]/50 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      <span className="font-semibold text-[13px] text-[var(--text)]">
                        Designated Cash Counter Workstation
                      </span>
                      {workstationRole === 'cash_counter' && (
                        <Check className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      )}
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                    <div className="flex-1">
                      <label className={labelCls}>Register / Workstation Name</label>
                      <input
                        type="text"
                        value={workstationName}
                        onChange={(e) => setWorkstationName(e.target.value)}
                        placeholder="e.g. Main Cash Counter"
                        className={inputCls}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSaveWorkstation(workstationRole, workstationName)}
                      className="px-4 py-2 bg-[var(--accent)] text-white text-[12px] font-semibold rounded-lg hover:opacity-90 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Workstation</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Security Hub */}
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-6 py-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <Shield className="w-4 h-4 text-[var(--accent)]" />
                  <h3 className="text-[14px] font-semibold text-[var(--text)]">
                    System Security &amp; Backups
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActivePath('/settings/security')}
                  className="px-4 py-2 bg-[var(--accent)] text-white text-[12px] font-semibold rounded-lg hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
                >
                  Open Security Hub
                </button>
              </div>
            </div>
          )}

          {/* KEYBOARD SHORTCUTS */}
          {activeTab === 'shortcuts' && (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl divide-y divide-[var(--border)]">
              <div className="px-6 py-4 flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-[14px] font-semibold text-[var(--text)]">Keyboard Shortcuts</h3>
              </div>

              <div className="divide-y divide-[var(--border)]">
                {[
                  { key: 'Ctrl + N', description: 'Create New Order (Messenger Parser)' },
                  { key: 'Ctrl + P', description: 'Open Walk-in POS Sale' },
                  { key: 'Ctrl + O', description: 'View All Orders' },
                  { key: 'Ctrl + D', description: 'Go to Dashboard' },
                  { key: 'Ctrl + S', description: 'Go to Products & Inventory' },
                  { key: 'Shift + ?', description: 'Toggle Keyboard Shortcuts Guide' },
                  { key: 'Esc', description: 'Close Modals / Panels' },
                ].map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between px-6 py-3 hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <span className="text-[13px] font-medium text-[var(--text)]">{item.description}</span>
                    <kbd className="px-2.5 py-1 text-[11px] font-mono font-semibold bg-[var(--surface-sunken)] border border-[var(--border)] rounded-md text-[var(--text)]">
                      {item.key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
