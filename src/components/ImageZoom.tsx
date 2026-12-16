import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const MAX_SCALE = 5
/** 沒放大時，上滑或下滑超過這個距離放開就關閉 */
const DISMISS_DISTANCE = 100

/**
 * 全螢幕看圖：雙指縮放、單指拖曳、點兩下放大／還原；沒放大時上滑或下滑、或點一下空白處都能關閉。
 * 用 portal 畫在最上層；所有事件都擋下來，免得傳到底下的卡片（翻面、滑動）。
 */
export function ImageZoom({ src, onClose }: { src: string; onClose: () => void }) {
  const [view, setViewState] = useState({ scale: 1, x: 0, y: 0 })
  // 目前的縮放與位置也記在 ref：手勢事件連續進來時，畫面狀態可能還沒更新
  const viewRef = useRef(view)
  const setView = (v: { scale: number; x: number; y: number }) => {
    viewRef.current = v
    setViewState(v)
  }
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ dist: number; scale: number; x: number; y: number; px: number; py: number } | null>(null)
  const moved = useRef(false)
  // 沒放大時上下拖的距離；直接記在 ref，快速一甩時才不會讀到還沒更新的畫面狀態
  const dismissY = useRef(0)
  const lastTap = useRef(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const stop = (e: React.SyntheticEvent) => e.stopPropagation()

  const begin = () => {
    const pts = [...pointers.current.values()]
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length
    const dist = pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0
    const v = viewRef.current
    gesture.current = { dist, scale: v.scale, x: v.x, y: v.y, px: cx, py: cy }
  }

  const onDown = (e: React.PointerEvent) => {
    stop(e)
    try {
      // 手指滑出圖片範圍時也能繼續追蹤；有些瀏覽器會拒絕，拒絕也不影響縮放
      ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    } catch {
      /* 忽略 */
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1) {
      moved.current = false
      dismissY.current = 0
    }
    begin()
  }

  const onMove = (e: React.PointerEvent) => {
    stop(e)
    if (!pointers.current.has(e.pointerId) || !gesture.current) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const pts = [...pointers.current.values()]
    const g = gesture.current
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length
    if (Math.hypot(cx - g.px, cy - g.py) > 6) moved.current = true
    let scale = g.scale
    if (pts.length > 1 && g.dist > 0) {
      moved.current = true
      scale = Math.min(MAX_SCALE, Math.max(1, (g.scale * Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)) / g.dist))
    }
    if (scale > 1) {
      // 放大時單指拖曳＝移動圖片
      setView({ scale, x: g.x + cx - g.px, y: g.y + cy - g.py })
    } else if (pts.length === 1 && g.scale <= 1) {
      // 沒放大時單指上下拖＝準備關閉：圖片跟著手指上下移動
      dismissY.current = cy - g.py
      setView({ scale: 1, x: 0, y: dismissY.current })
    } else {
      dismissY.current = 0
      setView({ scale: 1, x: 0, y: 0 })
    }
  }

  const onUp = (e: React.PointerEvent, cancelled = false) => {
    stop(e)
    pointers.current.delete(e.pointerId)
    if (pointers.current.size > 0) {
      begin()
      return
    }
    const g = gesture.current
    gesture.current = null
    if (moved.current) {
      // 沒放大時上下滑：夠遠就關閉，不夠就彈回
      if (g && g.scale <= 1) {
        if (!cancelled && Math.abs(dismissY.current) > DISMISS_DISTANCE) onClose()
        else setView({ scale: 1, x: 0, y: 0 })
      }
      return
    }
    // 點一下：兩次點擊間隔很短＝點兩下放大／還原；否則點在圖片外面就關閉
    const t = Date.now()
    if (t - lastTap.current < 300) {
      lastTap.current = 0
      setView(viewRef.current.scale > 1 ? { scale: 1, x: 0, y: 0 } : { scale: 2.5, x: 0, y: 0 })
    } else {
      lastTap.current = t
      if ((e.target as HTMLElement).tagName !== 'IMG' && viewRef.current.scale <= 1) onClose()
    }
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="放大圖片"
      className="fixed inset-0 z-[80] flex items-center justify-center"
      // 上下拖得越遠，背景越淡，看得出「放開就會關閉」
      style={{ touchAction: 'none', background: `rgb(0 0 0 / ${view.scale > 1 ? 0.95 : Math.max(0.35, 0.95 - Math.abs(view.y) / 400)})` }}
      onClick={stop}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={(e) => onUp(e, true)}
    >
      <img
        src={src}
        alt="放大的圖片"
        draggable={false}
        className="max-h-full max-w-full select-none"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, transition: gesture.current ? 'none' : 'transform 150ms' }}
      />
      <button
        aria-label="關閉"
        className="pt-safe absolute top-2 right-2 flex h-12 w-12 items-center justify-center text-3xl text-white"
        onPointerDown={stop}
        onPointerUp={stop}
        onClick={(e) => {
          e.stopPropagation()
          onClose()
        }}
      >
        ×
      </button>
      <p className="pb-safe absolute bottom-3 text-sm text-white/70">雙指縮放 · 點兩下放大 · 上下滑或點空白處關閉</p>
    </div>,
    document.body,
  )
}
