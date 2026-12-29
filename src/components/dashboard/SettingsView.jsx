import { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Zap,
  Globe,
  Lock,
  ShieldCheck,
  LogOut,
  Copy,
  Check,
  Radio,
  User,
  ArrowLeftRight,
  Monitor,
  Trash2,
  ListTodo,
  Plus,
  Save,
  BellRing,
  Send
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../utils/dateFilterUtils';

function summarizeUserAgent(ua = '') {
  const s = String(ua);
  const browser = s.includes('Edg/') ? 'Edge'
    : s.includes('Chrome/') ? 'Chrome'
      : s.includes('Firefox/') ? 'Firefox'
        : s.includes('Safari/') ? 'Safari'
          : 'Browser';
  const os = s.includes('Windows') ? 'Windows'
    : s.includes('Mac OS') ? 'macOS'
      : s.includes('Android') ? 'Android'
        : s.includes('iPhone') || s.includes('iPad') ? 'iOS'
          : s.includes('Linux') ? 'Linux'
            : 'Device';
  return `${browser} on ${os}`;
}

export default function SettingsView({ onLogout }) {
  const { getAuthHeaders, user, logoutAllDevices } = useAuth();

  // Diagnostics & Webhook test state
  const [pinging, setPinging] = useState(false);
  const [pingResult, setPingResult] = useState(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [webhookTestResult, setWebhookTestResult] = useState(null);

  // Active Sessions state
  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [revokingId, setRevokingId] = useState(null);

  // Deal Stage Playbooks state
  const [playbooks, setPlaybooks] = useState([]);
  const [savingPlaybooks, setSavingPlaybooks] = useState(false);
  const [playbookMsg, setPlaybookMsg] = useState(null);

  // Off-Tab Slack Alerts & Daily Digest state
  const [slackConfig, setSlackConfig] = useState({
    enabled: false,
    hasWebhook: false,
    maskedWebhook: '',
    notifyOnLead: true,
    notifyDailyDigest: true
  });
  const [slackWebhookInput, setSlackWebhookInput] = useState('');
  const [savingSlack, setSavingSlack] = useState(false);
  const [testingSlack, setTestingSlack] = useState(false);
  const [slackMsg, setSlackMsg] = useState(null);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await fetch('/api/auth?sessions=1', {
        credentials: 'include',
        headers: getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (Array.isArray(data.sessions)) {
          setSessions(data.sessions);
        }
      }
    } catch {
      // Ignore network errors cleanly
    } finally {
      setLoadingSessions(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [sessRes, pbRes, slRes] = await Promise.allSettled([
          fetch('/api/auth?sessions=1', {
            credentials: 'include',
            headers: getAuthHeaders()
          }),
          fetch('/api/settings?type=playbooks', {
            headers: getAuthHeaders()
          }),
          fetch('/api/settings?type=slack', {
            headers: getAuthHeaders()
          })
        ]);
        if (active && sessRes.status === 'fulfilled' && sessRes.value.ok) {
          const data = await sessRes.value.json().catch(() => ({}));
          if (Array.isArray(data.sessions)) {
            setSessions(data.sessions);
          }
        }
        if (active && pbRes.status === 'fulfilled' && pbRes.value.ok) {
          const pbData = await pbRes.value.json().catch(() => ({}));
          if (Array.isArray(pbData.playbooks)) {
            setPlaybooks(pbData.playbooks);
          }
        }
        if (active && slRes.status === 'fulfilled' && slRes.value.ok) {
          const slData = await slRes.value.json().catch(() => ({}));
          if (slData.slack) {
            setSlackConfig(slData.slack);
          }
        }
      } catch {
        // Ignore network errors cleanly
      }
    }
    init();
    return () => { active = false; };
  }, [getAuthHeaders]);

  const handleSavePlaybooks = async () => {
    setSavingPlaybooks(true);
    setPlaybookMsg(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ action: 'savePlaybooks', playbooks })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save stage playbooks.');
      }
      if (Array.isArray(data.playbooks)) setPlaybooks(data.playbooks);
      setPlaybookMsg({ type: 'success', text: 'Stage playbooks saved and active for deal stage transitions.' });
    } catch (err) {
      setPlaybookMsg({ type: 'error', text: err.message || 'Could not save playbooks.' });
    } finally {
      setSavingPlaybooks(false);
    }
  };

  const handleSaveSlackConfig = async () => {
    setSavingSlack(true);
    setSlackMsg(null);
    try {
      const payload = {
        enabled: slackConfig.enabled,
        notifyOnLead: slackConfig.notifyOnLead,
        notifyDailyDigest: slackConfig.notifyDailyDigest,
        ...(slackWebhookInput.trim() ? { webhookUrl: slackWebhookInput.trim() } : {})
      };
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ action: 'saveSlack', slack: payload })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save Slack configuration.');
      if (data.slack) setSlackConfig(data.slack);
      setSlackWebhookInput('');
      setSlackMsg({ type: 'success', text: 'Slack alert settings saved cleanly.' });
    } catch (err) {
      setSlackMsg({ type: 'error', text: err.message || 'Could not save Slack settings.' });
    } finally {
      setSavingSlack(false);
    }
  };

  const handleSendTestSlackDigest = async () => {
    setTestingSlack(true);
    setSlackMsg(null);
    try {
      const res = await fetch('/api/sync?view=digest&test=1', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ test: true })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not send Slack test digest.');
      }
      setSlackMsg({
        type: 'success',
        text: `Test Slack digest sent! (${data.overdueCount} overdue, ${data.dueTodayCount} due today, ${data.atRiskDeals} at-risk deals)`
      });
    } catch (err) {
      setSlackMsg({ type: 'error', text: err.message || 'Slack test digest failed.' });
    } finally {
      setTestingSlack(false);
    }
  };

  const handleRevokeSession = async (sessionId) => {
    if (!sessionId || revokingId) return;
    setRevokingId(sessionId);
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
        body: JSON.stringify({ action: 'revoke_session', sessionId })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.revokedCurrent && onLogout) {
          onLogout();
          return;
        }
        if (Array.isArray(data.sessions)) {
          setSessions(data.sessions);
        } else {
          setSessions(prev => prev.filter(s => s.id !== sessionId));
        }
      }
    } finally {
      setRevokingId(null);
    }
  };

  const webhookUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/api/hubspot-webhook`
    : '/api/hubspot-webhook';

  const handleCopyWebhook = () => {
    navigator.clipboard.writeText(webhookUrl);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2500);
  };

  const handleTestWebhook = async () => {
    setTestingWebhook(true);
    setWebhookTestResult(null);
    const start = performance.now();
    try {
      const testPayload = [
        {
          subscriptionType: 'contact.propertyChange',
          objectId: 999999,
          propertyName: 'lifecyclestage',
          propertyValue: 'test_sync',
          changeSource: 'CRM',
          occurredAt: Date.now()
        }
      ];
      const res = await fetch('/api/hubspot-webhook?dryRun=true', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(testPayload)
      });
      const latency = Math.round(performance.now() - start);
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        setWebhookTestResult({
          success: true,
          status: res.status,
          latency: `${latency}ms`,
          message: data.message || `Webhook endpoint active and responding (HTTP ${res.status})`
        });
      } else {
        setWebhookTestResult({
          success: false,
          status: res.status,
          latency: `${latency}ms`,
          message: data.error || `Webhook endpoint returned HTTP ${res.status}`
        });
      }
    } catch (err) {
      setWebhookTestResult({
        success: false,
        status: 500,
        latency: 'N/A',
        message: err.message || 'Failed to connect to webhook endpoint'
      });
    } finally {
      setTestingWebhook(false);
    }
  };

  const runDiagnosticPing = async () => {
    setPinging(true);
    setPingResult(null);
    const start = performance.now();
    try {
      const res = await fetch('/api/contacts', {
        headers: getAuthHeaders()
      });
      const latency = Math.round(performance.now() - start);
      if (res.ok) {
        setPingResult({
          success: true,
          status: res.status,
          latency: `${latency}ms`,
          message: 'HubSpot API connection healthy and authenticated'
        });
      } else {
        setPingResult({
          success: false,
          status: res.status,
          latency: `${latency}ms`,
          message: `API responded with HTTP status ${res.status}`
        });
      }
    } catch (err) {
      setPingResult({
        success: false,
        status: 500,
        latency: 'N/A',
        message: err.message || 'Network connection failed'
      });
    } finally {
      setPinging(false);
    }
  };

  const isSuper = user?.role === 'super_admin' || user?.role === 'admin';

  return (
    <div className="space-y-5 animate-fade-in font-sans pb-4">
      {/* 1. Inbound HubSpot CRM Webhook Card */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-[0_4px_24px_rgba(0,0,0,0.03)] space-y-5">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-[#F7941D]/15 to-[#EE3124]/15 border border-[#EE3124]/20 flex items-center justify-center text-[#EE3124] shadow-2xs shrink-0">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h3 className="font-extrabold text-base sm:text-lg text-slate-900 tracking-tight">
                  HubSpot CRM Webhook
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1.5 shadow-2xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Active Listener
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 font-medium mt-0.5">
                Captures real-time record creations and updates made directly in your HubSpot portal.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleTestWebhook}
            disabled={testingWebhook}
            className="px-4 py-2 rounded-2xl bg-gradient-to-r from-[#F7941D] to-[#EE3124] hover:from-[#e58312] hover:to-[#d82417] text-white font-bold text-xs sm:text-sm transition-all shadow-md shadow-orange-600/20 flex items-center gap-2 disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Radio className={`w-3.5 h-3.5 ${testingWebhook ? 'animate-spin' : ''}`} />
            <span>{testingWebhook ? 'Testing...' : 'Test Webhook Ingestion'}</span>
          </button>
        </div>

        {/* Webhook Test Feedback Banner */}
        {webhookTestResult && (
          <div className={`p-4 rounded-2xl border text-xs sm:text-sm space-y-1 transition-all ${
            webhookTestResult.success
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}>
            <div className="flex items-center justify-between font-bold">
              <span className="flex items-center gap-2">
                {webhookTestResult.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                {webhookTestResult.message}
              </span>
              <span className="font-mono text-xs font-extrabold px-2 py-0.5 rounded-md bg-white/70 border border-current/20">
                {webhookTestResult.latency}
              </span>
            </div>
          </div>
        )}

        {/* Target URL Input Box */}
        <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/80 space-y-2.5">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs sm:text-sm font-extrabold text-slate-900 block">
                Target Webhook URL
              </span>
              <p className="text-xs text-slate-500 font-medium">
                Add this URL to your HubSpot Developer App under <span className="font-bold text-slate-700">Webhooks → Target URL</span>
              </p>
            </div>

            <button
              type="button"
              onClick={handleCopyWebhook}
              className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-extrabold text-xs transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer shrink-0"
            >
              {copiedWebhook ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  <span>Copy Webhook URL</span>
                </>
              )}
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-900 text-slate-100 font-mono text-xs sm:text-sm break-all flex items-center justify-between gap-3 border border-slate-800 shadow-inner">
            <span className="text-emerald-400 font-bold select-all">{webhookUrl}</span>
            <span className="text-[10px] text-slate-400 uppercase tracking-widest shrink-0 font-sans font-extrabold bg-slate-800 px-2.5 py-1 rounded-lg">
              POST Endpoint
            </span>
          </div>
        </div>
      </div>

      {/* 2. Integration Health & Synchronization Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* HubSpot Connection Status */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.02)] flex flex-col justify-between space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900">HubSpot CRM Integration</h3>
              <p className="text-xs text-slate-500 font-medium">REST API v3 bi-directional data bridge</p>
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/80 border border-slate-200/60">
              <span className="text-slate-500 font-semibold">Connection Status</span>
              <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Connected & Synchronized
              </span>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/80 border border-slate-200/60">
              <span className="text-slate-500 font-semibold">Background Auto-Sync</span>
              <span className="font-bold text-slate-800">Every 60 seconds</span>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/80 border border-slate-200/60">
              <span className="text-slate-500 font-semibold">Supported CRM Modules</span>
              <span className="font-bold text-slate-800">Contacts, Companies, Deals</span>
            </div>
          </div>
        </div>

        {/* API Health & Latency Test */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.02)] flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm sm:text-base text-slate-900">API Health Diagnostics</h3>
                  <p className="text-xs text-slate-500 font-medium">Verify live API responsiveness and latency</p>
                </div>
              </div>

              <button
                type="button"
                onClick={runDiagnosticPing}
                disabled={pinging}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-2xs shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${pinging ? 'animate-spin' : ''}`} />
                <span>{pinging ? 'Checking...' : 'Run Diagnostics'}</span>
              </button>
            </div>

            <div className="mt-4">
              {pingResult ? (
                <div className={`p-3.5 rounded-2xl border text-xs sm:text-sm space-y-1 ${
                  pingResult.success
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}>
                  <div className="flex items-center justify-between font-bold">
                    <span className="flex items-center gap-2">
                      {pingResult.success ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                      <span>{pingResult.message}</span>
                    </span>
                    <span className="font-mono text-xs font-extrabold px-2 py-0.5 rounded-md bg-white/70 border border-current/20">
                      {pingResult.latency}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/70 text-xs text-slate-500 flex items-center gap-2.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span>Ready for diagnostics. Click "Run Diagnostics" to verify live latency.</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
            <span className="font-medium">Data Transport: HTTPS / TLS 1.3</span>
            <span className="font-bold text-emerald-600">Encrypted</span>
          </div>
        </div>
      </div>

      {/* 3. Deal Stage → Task Playbooks Card */}
      {isSuper && (
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-[0_4px_24px_rgba(0,0,0,0.03)] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-teal-50 text-[#00A389] border border-teal-200/80 flex items-center justify-center shrink-0">
                <ListTodo className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                  Deal Stage → Follow-up Task Playbooks
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  Automatically create deduplicated HubSpot follow-up tasks when a deal enters a target stage.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPlaybooks(prev => ([
                  ...prev,
                  {
                    id: `pb-${Date.now()}`,
                    enabled: true,
                    stageMatch: 'Follow up 3',
                    subjectTemplate: 'Final check-in: {{dealname}}',
                    bodyTemplate: '',
                    dueBusinessDays: 2,
                    priority: 'MEDIUM',
                    queueName: '',
                    repeatEnabled: false,
                    repeatCount: 1,
                    repeatUnit: 'WEEKS'
                  }
                ]))}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Playbook</span>
              </button>
              <button
                type="button"
                disabled={savingPlaybooks}
                onClick={handleSavePlaybooks}
                className="px-3.5 py-2 rounded-xl bg-[#00A389] hover:bg-[#008f77] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingPlaybooks ? 'Saving...' : 'Save Rules'}</span>
              </button>
            </div>
          </div>

          {playbookMsg && (
            <div className={`p-3 rounded-2xl border text-xs font-bold ${
              playbookMsg.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}>
              {playbookMsg.text}
            </div>
          )}

          <div className="space-y-3">
            {playbooks.map((pb, idx) => (
              <div key={pb.id || idx} className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 font-extrabold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(pb.enabled)}
                      onChange={(e) => setPlaybooks(prev => prev.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item)))}
                      className="rounded border-slate-300 text-[#00A389] focus:ring-[#00A389]"
                    />
                    <span>{pb.enabled ? 'Enabled' : 'Disabled'}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setPlaybooks(prev => prev.filter((_, i) => i !== idx))}
                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    title="Remove rule"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Trigger Stage</label>
                    <input
                      type="text"
                      value={pb.stageMatch || ''}
                      onChange={(e) => setPlaybooks(prev => prev.map((item, i) => (i === idx ? { ...item, stageMatch: e.target.value } : item)))}
                      placeholder="e.g. Onboarding"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold text-slate-800"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Task Title ({'{{dealname}}'})</label>
                    <input
                      type="text"
                      value={pb.subjectTemplate || ''}
                      onChange={(e) => setPlaybooks(prev => prev.map((item, i) => (i === idx ? { ...item, subjectTemplate: e.target.value } : item)))}
                      placeholder="Onboard new client: {{dealname}}"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold text-slate-800"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Due (+BD)</label>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={pb.dueBusinessDays ?? 1}
                        onChange={(e) => setPlaybooks(prev => prev.map((item, i) => (i === idx ? { ...item, dueBusinessDays: Number(e.target.value) } : item)))}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold text-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Queue</label>
                      <input
                        type="text"
                        value={pb.queueName || ''}
                        onChange={(e) => setPlaybooks(prev => prev.map((item, i) => (i === idx ? { ...item, queueName: e.target.value } : item)))}
                        placeholder="Client delivery"
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold text-slate-800"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Off-Tab Slack Alerts & Daily Sales Digest */}
      {isSuper && (
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-[0_4px_24px_rgba(0,0,0,0.03)] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200/80 flex items-center justify-center shrink-0">
                <BellRing className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                  Off-Tab Slack Alerts &amp; Daily Digest
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  Send morning follow-up summaries &amp; instant lead alerts to Slack even when Chrome is closed.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={testingSlack}
                onClick={handleSendTestSlackDigest}
                className="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{testingSlack ? 'Sending...' : 'Send Test Digest'}</span>
              </button>
              <button
                type="button"
                disabled={savingSlack}
                onClick={handleSaveSlackConfig}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingSlack ? 'Saving...' : 'Save Slack'}</span>
              </button>
            </div>
          </div>

          {slackMsg && (
            <div className={`p-3 rounded-2xl border text-xs font-bold ${
              slackMsg.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}>
              {slackMsg.text}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
            <div className="md:col-span-6 space-y-1.5">
              <label className="block text-[10px] font-bold uppercase text-slate-400">
                Slack Incoming Webhook URL {slackConfig.hasWebhook ? `(Saved: ${slackConfig.maskedWebhook})` : ''}
              </label>
              <input
                type="password"
                value={slackWebhookInput}
                onChange={(e) => setSlackWebhookInput(e.target.value)}
                placeholder={slackConfig.hasWebhook ? 'Enter new webhook URL to replace existing...' : 'https://hooks.slack.com/services/...'}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
            </div>

            <div className="md:col-span-6 flex flex-wrap items-center gap-4 pt-3 md:pt-5">
              <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(slackConfig.enabled)}
                  onChange={(e) => setSlackConfig(prev => ({ ...prev, enabled: e.target.checked }))}
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span>Enable Slack Alerts</span>
              </label>
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(slackConfig.notifyOnLead)}
                  onChange={(e) => setSlackConfig(prev => ({ ...prev, notifyOnLead: e.target.checked }))}
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span>New Public Lead Ping</span>
              </label>
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(slackConfig.notifyDailyDigest)}
                  onChange={(e) => setSlackConfig(prev => ({ ...prev, notifyDailyDigest: e.target.checked }))}
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span>Daily Digest (/api/sync?view=digest)</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* 5. Active Sessions & Account Security */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-[0_4px_24px_rgba(0,0,0,0.03)] space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-purple-500/15 to-indigo-500/15 border border-purple-200/80 text-purple-700 flex items-center justify-center font-black text-sm shrink-0 shadow-2xs">
              <User className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-sm sm:text-base text-slate-900">
                  {user?.name || 'Administrator'}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-purple-50 text-purple-800 border border-purple-200 uppercase tracking-wider">
                  {isSuper ? 'Admin' : 'Team Member'}
                </span>
              </div>
              <div className="text-xs text-slate-500 font-medium flex flex-wrap items-center gap-2 mt-0.5">
                <span>{user?.email || 'admin@starkedge.com'}</span>
                <span>•</span>
                <span className="inline-flex items-center gap-1 text-emerald-600 font-bold">
                  <Lock className="w-3 h-3" />
                  15m Memory JWT + HttpOnly Refresh Rotation
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto">
            {logoutAllDevices && (
              <button
                type="button"
                onClick={logoutAllDevices}
                className="px-3.5 py-2 rounded-2xl bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-700 border border-rose-200 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Sign Out All Devices</span>
              </button>
            )}
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="px-4 py-2 rounded-2xl bg-slate-100 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-700 border border-slate-200 text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shadow-2xs"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </div>

        {/* Active Device Sessions List */}
        <div className="pt-3 border-t border-slate-100 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Active Sessions ({sessions.length})
            </span>
            <button
              type="button"
              onClick={loadSessions}
              disabled={loadingSessions}
              className="text-xs font-bold text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${loadingSessions ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {sessions.length === 0 ? (
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 text-xs text-slate-500">
              {loadingSessions ? 'Loading active sessions...' : 'No active refresh sessions recorded yet.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-2xl overflow-hidden">
              {sessions.map((s) => (
                <div key={s.id} className="px-4 py-3 bg-slate-50/40 hover:bg-white flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                      <Monitor className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-slate-900 truncate">
                          {summarizeUserAgent(s.userAgent)}
                        </span>
                        {s.isCurrent && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold">
                            This Device
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        IP: {s.ipAddress} • Signed in {formatDateTime(s.createdAt)} • Expires {formatDateTime(s.expiresAt)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={revokingId === s.id}
                    onClick={() => handleRevokeSession(s.id)}
                    className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 hover:border-rose-200 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{s.isCurrent ? 'Revoke & Sign Out' : 'Revoke'}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
