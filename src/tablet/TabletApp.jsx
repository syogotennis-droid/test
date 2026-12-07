import { useIdleTimeout } from '../lib/useIdleTimeout'
import React, { useState, useEffect, useRef } from 'react'
import { initDB, adminLogin, adminLogout, isDeviceRegistered, startOutboxSync, dropAdminToken, ADMIN_PIN_LENGTH } from '../lib/db'
import { handlePunch, finishClockOut } from '../lib/punchFlow'
import ModeSelectScreen from '../screens/ModeSelectScreen'
import QRScreen from '../screens/QRScreen'
import WorkSelectScreen from '../screens/WorkSelectScreen'
import CompleteScreen from '../screens/CompleteScreen'
import AdminScreen from '../screens/AdminScreen'
import EmployeeCalendarScreen from '../screens/EmployeeCalendarScreen'
import DeviceSetupScreen from '../screens/DeviceSetupScreen'
import SyncStatus from '../screens/SyncStatus'
import { PRODUCT_NAME } from '../lib/product'
import styles from './TabletApp.module.css'

const STATE = {
  LOADING: 'loading',
  MODE: 'mode',
  QR: 'qr',
  WORK: 'work',
  COMPLETE: 'complete',
  ADMIN: 'admin',
  CHECK: 'check',
}

const ADMIN_TAP_COUNT = 1
const ADMIN_TAP_TIMEOUT = 3000
const MIN_ADMIN_PIN = 4 // a PIN set before 6 digits were required

function AdminPinOverlay({ onSuccess, onClose }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const keys = ['1','2','3','4','5','6','7','8','9','','0','⌫']
  function press(k) {
    if (k === '⌫') { setPin(p => p.slice(0, -1)); setError(''); return }
    if (k === '') return
    if (pin.length >= ADMIN_PIN_LENGTH) return
    setPin(p => p + k)
    setError('')
  }
  async function confirm() {
    if (pin.length < MIN_ADMIN_PIN) { setError(`${ADMIN_PIN_LENGTH}桁で入力`); return }
    if (checking) return
    setChecking(true)
    const r = await adminLogin(pin)
    setChecking(false)
    if (r.ok) onSuccess()
    else { setError(r.message); setPin('') }
  }
  return (
    <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.6)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:200}}>
      <div style={{background:'#fff',borderRadius:20,padding:'28px 24px 24px',width:'min(340px,92vw)',display:'flex',flexDirection:'column',gap:16}}>
        <div style={{textAlign:'center',fontWeight:700,fontSize:'0.8rem',color:'#64748b'}}>{PRODUCT_NAME}</div>
        <div style={{textAlign:'center',fontWeight:800,fontSize:'1.1rem',color:'#1a3f6f'}}>管理者ログイン</div>
        <div style={{display:'flex',justifyContent:'center',gap:8,flexWrap:'wrap'}}>
          {Array.from({length:ADMIN_PIN_LENGTH}).map((_,i) => (
            <span key={i} style={{width:12,height:12,borderRadius:'50%',border:'2px solid #9baab8',background:i<pin.length?'#1a5fa8':'transparent',display:'inline-block'}}/>
          ))}
        </div>
        {error && <div style={{textAlign:'center',color:'#dc2626',fontWeight:700,fontSize:'0.9rem'}}>{error}</div>}
        <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8}}>
          {keys.map((k,i) => (
            <button key={i} onClick={() => press(k)} disabled={k===''} style={{height:56,border:'2px solid #e2e8f0',borderRadius:10,background:k==='⌫'?'#fee2e2':'#f8fafc',fontSize:'1.4rem',fontWeight:700,color:k==='⌫'?'#dc2626':'#1a3f6f',cursor:k===''?'default':'pointer',opacity:k===''?0:1}}>
              {k}
            </button>
          ))}
        </div>
        <div style={{display:'flex',gap:8}}>
          <button onClick={onClose} style={{flex:1,height:44,border:'2px solid #d1d5db',borderRadius:10,background:'#fff',color:'#374151',fontWeight:700,cursor:'pointer'}}>キャンセル</button>
          <button onClick={confirm} disabled={pin.length < MIN_ADMIN_PIN} style={{flex:2,height:44,border:'none',borderRadius:10,background:'#1a5fa8',color:'#fff',fontWeight:800,fontSize:'1rem',cursor:'pointer',opacity:pin.length<MIN_ADMIN_PIN?0.4:1}}>確認 →</button>
        </div>
      </div>
    </div>
  )
}

// Admin screen opened on the punch tablet: back to the punch screen after 30 minutes without a touch
function KioskAdmin({ onBack }) {
  useIdleTimeout(onBack, { ms: 30 * 60 * 1000 })
  return <AdminScreen isTablet={true} onBack={onBack} />
}

export default function TabletApp() {
  const [state, setState] = useState(STATE.LOADING)
  const [mode, setMode] = useState(null)
  const [currentUser, setCurrentUser] = useState(null)
  const [completedInfo, setCompletedInfo] = useState(null)
  const [workCtx, setWorkCtx] = useState(null)
  const [flashError, setFlashError] = useState(null)
  const [networkError, setNetworkError] = useState(null)
  const [isOnline, setIsOnline] = useState(navigator.onLine)
  const [adminTaps, setAdminTaps] = useState(0)
  const [adminPinMode, setAdminPinMode] = useState(false)
  const [deviceReady, setDeviceReady] = useState(isDeviceRegistered)
  const adminTapTimer = useRef(null)

  useEffect(() => {
    // the punch screen never runs with an admin login left over from an earlier admin screen
    if (isDeviceRegistered()) dropAdminToken()
    const timer = setTimeout(() => {
      setNetworkError('接続タイムアウト。接続を確認してください')
      setState(STATE.MODE)
    }, 10000)
    initDB()
      .then(() => { clearTimeout(timer); setState(STATE.MODE) })
      .catch(e => { clearTimeout(timer); setNetworkError('初期化エラー: ' + (e?.message || e)); setState(STATE.MODE) })
    const onAuthRequired = e => {
      if (e.detail?.need === 'device') setDeviceReady(false)
      else setState(s => (s === STATE.ADMIN ? STATE.MODE : s))
    }
    window.addEventListener('auth-required', onAuthRequired)
    const stopSync = startOutboxSync()

    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      stopSync()
      window.removeEventListener('auth-required', onAuthRequired)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  function showFlash(msg) {
    setFlashError(msg)
    setTimeout(() => setFlashError(null), 2800)
  }

  function resetToMode() {
    setCurrentUser(null)
    setMode(null)
    setState(STATE.MODE)
  }

  function handleAdminTap() {
    if (adminTapTimer.current) clearTimeout(adminTapTimer.current)
    const newCount = adminTaps + 1
    setAdminTaps(newCount)
    if (newCount >= ADMIN_TAP_COUNT) {
      setAdminTaps(0)
      setAdminPinMode(true)
      return
    }
    adminTapTimer.current = setTimeout(() => setAdminTaps(0), ADMIN_TAP_TIMEOUT)
  }

  function handleModeSelect(selectedMode) {
    setMode(selectedMode)
    setState(STATE.QR)
  }

  async function handleUserScanned(user) {
    try {
      if (mode === '確認') {
        setCurrentUser(user)
        setState(STATE.CHECK)
        return
      }
      const r = await handlePunch(mode, user)
      if (r.kind === 'error') {
        showFlash(r.message)
        setTimeout(resetToMode, 2800)
        return
      }
      if (r.kind === 'complete') { setCompletedInfo(r.info); setState(STATE.COMPLETE); return }
      setWorkCtx(r.ctx)
      setCurrentUser(user)
      setState(STATE.WORK)
    } catch (e) {
      setNetworkError('通信エラー。接続を確認してください')
    }
  }

  async function handleWorkComplete(workItems, options) {
    // a failure is shown on the work input screen (which keeps what was entered)
    setCompletedInfo(await finishClockOut(workCtx, workItems, options))
    setWorkCtx(null)
    setState(STATE.COMPLETE)
  }

  function handleDone() {
    setWorkCtx(null)
    setCurrentUser(null)
    setCompletedInfo(null)
    setMode(null)
    setNetworkError(null)
    setState(STATE.MODE)
  }

  if (state === STATE.LOADING) {
    return (
      <div className={styles.loading}>
        <div className={styles.spinner} />
        <span>起動中</span>
        {networkError && (
          <div className={styles.loadingError}>
            <p>{networkError}</p>
            <button onClick={() => window.location.reload()}>再読み込み</button>
          </div>
        )}
      </div>
    )
  }

  if (!deviceReady) {
    return <DeviceSetupScreen onDone={() => setDeviceReady(true)} />
  }

  if (state === STATE.ADMIN) {
    return <KioskAdmin onBack={() => { adminLogout(); handleDone() }} />
  }

  if (state === STATE.CHECK && currentUser) {
    return <EmployeeCalendarScreen user={currentUser} onBack={handleDone} />
  }

  return (
    <div className={styles.root}>
      {/* オフライン・通信エラーバナー */}
      {(!isOnline || networkError) && (
        <div className={styles.networkBanner}>
          <span className={styles.bannerIcon}>{!isOnline ? '📡' : '⚠️'}</span>
          <span className={styles.bannerText}>
            {!isOnline ? 'オフライン — 打刻は端末に保存し、接続回復後に自動送信' : networkError}
          </span>
          {networkError && (
            <button className={styles.bannerClose} onClick={() => setNetworkError(null)}>✕</button>
          )}
        </div>
      )}

      {state === STATE.MODE && (
        <ModeSelectScreen onSelect={handleModeSelect} />
      )}

      {state === STATE.QR && (
        <QRScreen mode={mode} onUserScanned={handleUserScanned} onCancel={resetToMode} />
      )}

      {state === STATE.WORK && currentUser && workCtx && (
        <WorkSelectScreen
          user={currentUser}
          ctx={workCtx}
          onComplete={handleWorkComplete}
          onCancel={resetToMode}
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

      {/* 管理画面へのボタン（打刻画面のみ表示。毎回管理者PINを聞く） */}
      {state === STATE.MODE && (
        <button
          className={styles.adminTrigger}
          onClick={handleAdminTap}
          aria-label="管理"
        >
          {adminTaps > 0 ? `${ADMIN_TAP_COUNT - adminTaps}` : '⚙'}
        </button>
      )}

      {adminPinMode && (
        <AdminPinOverlay
          onSuccess={() => { setAdminPinMode(false); setState(STATE.ADMIN) }}
          onClose={() => { setAdminPinMode(false); setAdminTaps(0) }}
        />
      )}

      <SyncStatus />

      {/* 一時エラー（出勤済み・未出勤など） */}
      {flashError && (
        <div className={styles.flashOverlay}>
          <span className={styles.flashIcon}>⚠️</span>
          <span className={styles.flashText}>{flashError}</span>
        </div>
      )}
    </div>
  )
}
