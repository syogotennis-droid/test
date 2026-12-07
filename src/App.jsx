import React, { useState, useEffect } from 'react'
import { StatusBar, Style } from '@capacitor/status-bar'
import { useIdleTimeout } from './lib/useIdleTimeout'
import { initDB, adminLogin, adminLogout, isDeviceRegistered, startOutboxSync, dropAdminToken, ADMIN_PIN_LENGTH } from './lib/db'
import { handlePunch, finishClockOut } from './lib/punchFlow'
import ModeSelectScreen from './screens/ModeSelectScreen'
import QRScreen from './screens/QRScreen'
import WorkSelectScreen from './screens/WorkSelectScreen'
import CompleteScreen from './screens/CompleteScreen'
import AdminScreen from './screens/AdminScreen'
import EmployeeCalendarScreen from './screens/EmployeeCalendarScreen'
import DeviceSetupScreen from './screens/DeviceSetupScreen'
import SyncStatus from './screens/SyncStatus'
import { PRODUCT_NAME } from './lib/product'
import styles from './App.module.css'

const STATE = {
  MODE: 'mode',
  QR: 'qr',
  WORK: 'work',
  COMPLETE: 'complete',
  ADMIN: 'admin',
  CHECK: 'check',
}

const ADMIN_TAP_COUNT = 1
const ADMIN_SESSION_KEY = 'adminSessionExpiry'
const ADMIN_SESSION_DURATION = 30 * 60 * 1000 // 30分
const ADMIN_TAP_TIMEOUT = 3000

// Admin screen opened from ⚙ on the punch tablet: back to the punch screen (logged out)
// after 30 minutes without a touch, like the admin screen on a PC
const KIOSK_ADMIN_IDLE_MS = 30 * 60 * 1000
function KioskAdmin({ onBack }) {
  useIdleTimeout(onBack, { ms: KIOSK_ADMIN_IDLE_MS })
  return <AdminScreen isTablet={true} onBack={onBack} />
}

function AdminPinOverlay({ onSuccess, onClose }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const inputRef = React.useRef(null)

  React.useEffect(() => { inputRef.current?.focus() }, [])

  // sent by itself at 6 digits; a PIN set before 6 digits were required (4 digits) is sent with
  // Enter or the button (sending at 4 would count a wrong try for every 6-digit PIN)
  async function submit(v) {
    if (checking || v.length < 4) return
    setChecking(true)
    const r = await adminLogin(v)
    setChecking(false)
    if (r.ok) onSuccess()
    else { setError(r.message); setPin('') }
  }

  function handleChange(e) {
    if (checking) return
    const v = e.target.value.replace(/\D/g, '').slice(0, ADMIN_PIN_LENGTH)
    setPin(v)
    setError('')
    if (v.length === ADMIN_PIN_LENGTH) submit(v)
  }

  return (
    <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.6)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:200}}>
      <div style={{background:'#fff',borderRadius:20,padding:'28px 24px 24px',width:'min(320px,88vw)',display:'flex',flexDirection:'column',gap:16}}>
        <div style={{textAlign:'center',fontWeight:700,fontSize:'0.8rem',color:'#64748b'}}>{PRODUCT_NAME}</div>
        <div style={{textAlign:'center',fontWeight:800,fontSize:'1.1rem',color:'#1a3f6f'}}>管理者ログイン</div>
        <input
          ref={inputRef}
          type="password"
          inputMode="numeric"
          maxLength={ADMIN_PIN_LENGTH}
          value={pin}
          onChange={handleChange}
          onKeyDown={e => { if (e.key === 'Escape') onClose(); else if (e.key === 'Enter') submit(pin) }}
          placeholder="●●●●●●"
          style={{textAlign:'center',fontSize:'1.8rem',letterSpacing:'0.4em',border:'2px solid #d1d5db',borderRadius:10,padding:'12px',outline:'none',fontFamily:'inherit',width:'100%',boxSizing:'border-box'}}
        />
        {error && <div style={{textAlign:'center',color:'#dc2626',fontWeight:700,fontSize:'0.9rem'}}>{error}</div>}
        <div style={{display:'flex',gap:8}}>
          <button onClick={onClose} style={{flex:1,height:44,border:'2px solid #d1d5db',borderRadius:10,background:'#fff',color:'#374151',fontWeight:700,cursor:'pointer'}}>キャンセル</button>
          <button onClick={() => submit(pin)} disabled={pin.length < 4 || checking} style={{flex:2,height:44,border:'none',borderRadius:10,background:'#1a5fa8',color:'#fff',fontWeight:800,cursor:'pointer',opacity:pin.length < 4 || checking ? 0.4 : 1}}>{checking ? '確認中' : 'ログイン'}</button>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [state, setState] = useState(STATE.MODE)
  const [mode, setMode] = useState(null)
  const [currentUser, setCurrentUser] = useState(null)
  const [completedInfo, setCompletedInfo] = useState(null)
  const [error, setError] = useState(null)
  const [dbReady, setDbReady] = useState(false)
  const [adminTaps, setAdminTaps] = useState(0)
  const [adminPinMode, setAdminPinMode] = useState(false)
  const [deviceReady, setDeviceReady] = useState(isDeviceRegistered)
  const [workCtx, setWorkCtx] = useState(null)
  const adminTapTimer = React.useRef(null)

  useEffect(() => {
    StatusBar.hide().catch(() => {})
    // the punch screen never runs with an admin login left over from an earlier admin screen
    if (isDeviceRegistered()) dropAdminToken()
    const timer = setTimeout(() => setDbReady(true), 8000)
    initDB()
      .then(() => { clearTimeout(timer); setDbReady(true) })
      .catch(err => { clearTimeout(timer); console.error('DB init error:', err); setDbReady(true) })
    const onAuthRequired = e => {
      if (e.detail?.need === 'device') { setDeviceReady(false); return }
      try { localStorage.removeItem(ADMIN_SESSION_KEY) } catch {}
      setState(s => (s === STATE.ADMIN ? STATE.MODE : s))
    }
    window.addEventListener('auth-required', onAuthRequired)
    const stopSync = startOutboxSync()
    return () => {
      stopSync()
      clearTimeout(timer)
      window.removeEventListener('auth-required', onAuthRequired)
    }
  }, [])

  function handleModeSelect(selectedMode) {
    setMode(selectedMode)
    setState(STATE.QR)
  }

  function showError(message) {
    setError(message)
    setTimeout(() => {
      setError(null)
      setMode(null)
      setState(STATE.MODE)
    }, 2500)
  }

  async function handleUserScanned(user) {
    if (mode === '確認') {
      setCurrentUser(user)
      setState(STATE.CHECK)
      return
    }
    try {
      const r = await handlePunch(mode, user)
      if (r.kind === 'error') { showError(r.message); return }
      if (r.kind === 'complete') { setCompletedInfo(r.info); setState(STATE.COMPLETE); return }
      setWorkCtx(r.ctx)
      setCurrentUser(user)
      setState(STATE.WORK)
    } catch (e) {
      console.error(e)
      showError('記録できません。再度実行してください')
    }
  }

  async function handleWorkComplete(workItems, options) {
    const info = await finishClockOut(workCtx, workItems, options)
    setCompletedInfo(info)
    setWorkCtx(null)
    setState(STATE.COMPLETE)
  }

  function handleDone() {
    setWorkCtx(null)
    setCurrentUser(null)
    setCompletedInfo(null)
    setMode(null)
    setState(STATE.MODE)
  }

  function handleCancel() {
    setCurrentUser(null)
    setMode(null)
    setState(STATE.MODE)
  }

  function leaveAdmin() {
    try { localStorage.removeItem(ADMIN_SESSION_KEY) } catch {}
    adminLogout()
    handleDone()
  }

  // The tablet's back button / gesture must not close the app (one history entry is kept in front
  // of it). From the QR / completion screens it goes back to the punch screen; on screens with input
  // (退勤の入力・勤務確認・管理画面) it does nothing, so nothing typed is lost without the usual questions.
  const backRef = React.useRef(null)
  backRef.current = () => {
    if (state === STATE.QR || state === STATE.COMPLETE) handleDone()
  }
  // Several guard entries are kept, and they are topped up whenever the screen is touched:
  // Chrome skips history entries that were added without a touch, so entries added only from
  // the back handler would not stop repeated presses of the back button.
  useEffect(() => {
    const GUARD = 3
    const level = () => (window.history.state && window.history.state.kioskGuard) || 0
    const topUp = () => {
      for (let n = level() + 1; n <= GUARD; n++) {
        try { window.history.pushState({ ...(window.history.state || {}), kioskGuard: n }, '') } catch { break }
      }
    }
    topUp()
    const onPop = () => { backRef.current?.(); topUp() }
    const onTouch = () => { if (level() < GUARD) topUp() }
    window.addEventListener('popstate', onPop)
    window.addEventListener('pointerdown', onTouch, true)
    window.addEventListener('keydown', onTouch, true)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('pointerdown', onTouch, true)
      window.removeEventListener('keydown', onTouch, true)
    }
  }, [])

  function handleAdminTap() {
    if (adminTapTimer.current) clearTimeout(adminTapTimer.current)
    const newCount = adminTaps + 1
    setAdminTaps(newCount)
    if (newCount >= ADMIN_TAP_COUNT) {
      // always ask for the PIN: an earlier admin login in this browser must not open it for an employee
      setAdminTaps(0)
      setAdminPinMode(true)
      return
    }
    adminTapTimer.current = setTimeout(() => {
      setAdminTaps(0)
    }, ADMIN_TAP_TIMEOUT)
  }

  if (!dbReady) {
    return (
      <div className={styles.loading}>
        <div className={styles.spinner} />
        <span>起動中</span>
      </div>
    )
  }

  if (!deviceReady) {
    return <DeviceSetupScreen onDone={() => setDeviceReady(true)} />
  }

  if (state === STATE.ADMIN) {
    return <KioskAdmin onBack={leaveAdmin} />
  }

  if (state === STATE.CHECK && currentUser) {
    return <EmployeeCalendarScreen user={currentUser} onBack={handleDone} />
  }

  return (
    <div className={styles.container}>
      {state === STATE.MODE && (
        <ModeSelectScreen onSelect={handleModeSelect} />
      )}

      {state === STATE.QR && (
        <QRScreen mode={mode} onUserScanned={handleUserScanned} onCancel={handleCancel} />
      )}

      {state === STATE.WORK && currentUser && workCtx && (
        <WorkSelectScreen
          user={currentUser}
          ctx={workCtx}
          onComplete={handleWorkComplete}
          onCancel={handleCancel}
        />
      )}

      {state === STATE.COMPLETE && completedInfo && (
        <CompleteScreen
          logType={completedInfo.logType}
          workItems={completedInfo.workItems}
          user={completedInfo.user}
          clockInTime={completedInfo.clockInTime}
          breakInfo={completedInfo.breakInfo}
          onDone={handleDone}
        />
      )}

      <SyncStatus />

      {error && (
        <div className={styles.errorOverlay}>
          <span className={styles.errorIcon}>⚠️</span>
          <span>{error}</span>
        </div>
      )}

      {state === STATE.MODE && (
        <button
          className={styles.adminTrigger}
          onClick={handleAdminTap}
          aria-label="管理"
          title={adminTaps > 0 ? `あと${ADMIN_TAP_COUNT - adminTaps}回` : '管理'}
        >
          {adminTaps > 0 ? `${ADMIN_TAP_COUNT - adminTaps}` : '⚙'}
        </button>
      )}

      {adminPinMode && (
        <AdminPinOverlay
          onSuccess={() => {
            try { localStorage.setItem(ADMIN_SESSION_KEY, String(Date.now() + ADMIN_SESSION_DURATION)) } catch {}
            setAdminPinMode(false)
            setState(STATE.ADMIN)
          }}
          onClose={() => { setAdminPinMode(false); setAdminTaps(0) }}
        />
      )}
    </div>
  )
}
