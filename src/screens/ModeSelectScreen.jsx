import React, { useState, useEffect } from 'react'
import { getTodayStatuses, getUsers, getClockOffsetMs, CLOCK_WARN_MS } from '../lib/db'
import { PRODUCT_NAME, PRODUCT_BRAND, PRODUCT_SUB } from '../lib/product'
import styles from './ModeSelectScreen.module.css'


function ScanIcon({ size = 48, color = '#333' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M6 19V6h13" stroke={color} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M6 29v13h13" stroke={color} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M42 19V6H29" stroke={color} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M42 29v13H29" stroke={color} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"/>
      <rect x="14" y="14" width="6" height="6" rx="1" fill={color}/>
      <rect x="28" y="14" width="6" height="6" rx="1" fill={color}/>
      <rect x="14" y="28" width="6" height="6" rx="1" fill={color}/>
      <rect x="21" y="21" width="6" height="6" rx="1" fill={color}/>
      <rect x="28" y="28" width="6" height="6" rx="1" fill={color}/>
    </svg>
  )
}

function Clock() {
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  const time     = now.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })
  const year     = now.toLocaleDateString('ja-JP', { year: 'numeric' })
  const monthDay = now.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' })

  return (
    <>
      <div className={styles.dateBox}>
        <div className={styles.dateYear}>{year}</div>
        <div className={styles.dateMonthDay}>{monthDay}</div>
      </div>
      <div className={styles.productName} aria-label={PRODUCT_NAME}>
        <span className={styles.productMark} aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><rect x="9" y="9" width="6" height="6" rx="1"/>
          </svg>
        </span>
        <span className={styles.productBrand}>{PRODUCT_BRAND}</span>
        <span className={styles.productSub}>{PRODUCT_SUB}</span>
      </div>
      <div className={styles.clockTime}>{time}</div>
    </>
  )
}

export default function ModeSelectScreen({ onSelect }) {
  const [checkedInCount, setCheckedInCount] = useState(0)
  // this tablet's clock compared with the server's (punch times come from this clock)
  const [clockOffset, setClockOffset] = useState(getClockOffsetMs)
  useEffect(() => {
    const on = e => setClockOffset(e.detail)
    window.addEventListener('clock-offset', on)
    return () => window.removeEventListener('clock-offset', on)
  }, [])
  const clockOff = Math.abs(clockOffset) > CLOCK_WARN_MS

  useEffect(() => {
    async function fetchCount() {
      const [statuses, users] = await Promise.all([getTodayStatuses(), getUsers()])
      setCheckedInCount(users.filter(u => statuses[u.id]).length)
    }
    fetchCount()
    const t = setInterval(fetchCount, 30000)
    return () => clearInterval(t)
  }, [])

  return (
    <div className={[styles.screen, clockOff ? styles.screenWarn : ''].join(' ')}>

      {clockOff && (
        <div className={styles.clockWarn} role="alert">
          この端末の時計が約{Math.round(Math.abs(clockOffset) / 60000)}分{clockOffset < 0 ? '進んで' : '遅れて'}います。打刻の時刻がずれるため、端末の設定で日付と時刻を合わせてください
        </div>
      )}

      {/* ヘッダー */}
      <div className={styles.header}>
        <Clock />
      </div>

      {/* メインエリア */}
      <div className={styles.main}>

        {/* 出勤・退勤ボタン */}
        <div className={styles.mainBtns}>
          <button className={`${styles.modeBtn} ${styles.clockIn}`} onClick={() => onSelect('出勤')}>
            <div className={styles.iconCircle}>
              <ScanIcon size={76} color="#16a34a" />
            </div>
            <span className={styles.modeLabel}>出勤</span>
          </button>
          <button className={`${styles.modeBtn} ${styles.clockOut}`} onClick={() => onSelect('退勤')}>
            <div className={styles.iconCircle}>
              <ScanIcon size={76} color="#dc2626" />
            </div>
            <span className={styles.modeLabel}>退勤</span>
          </button>
        </div>

        {/* 下部ステータスパネル */}
        <div className={styles.bottomPanel}>
          <button
            type="button"
            className={`${styles.modeBtn} ${styles.clockCheck}`}
            onClick={() => onSelect('確認')}
          >
            {/* on a narrow button it wraps only between 勤務確認 and ・編集 */}
            <span className={[styles.scanHintText, styles.checkLabel].join(' ')}>
              <span className={styles.noWrap}>勤務確認</span><span className={styles.noWrap}>・編集</span>
            </span>
          </button>
          <button
            type="button"
            className={`${styles.modeBtn} ${styles.clockBreak}`}
            onClick={() => onSelect('休憩')}
          >
            <span className={styles.scanHintText}>休憩・戻り</span>
          </button>
          <div className={styles.statusPanel}>
            <span className={styles.statusIconLarge}>👥</span>
            <div>
              <div className={styles.statusLabel}>本日の状況</div>
              <div className={styles.statusValue}>出勤中 {checkedInCount}名</div>
            </div>
          </div>
        </div>

      </div>
    </div>
  )
}
