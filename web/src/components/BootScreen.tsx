export function BootScreen({ connected }: { connected: boolean }) {
  return (
    <div className="boot">
      <div className="boot-mark">▚</div>
      <div className="boot-title">DECKMON</div>
      <div className={`boot-status ${connected ? 'ok' : ''}`} role="status">
        {connected ? 'LINK ACQUIRED' : 'WAITING FOR LINK'}
      </div>
      <div className="boot-hint">adb reverse tcp:8080 tcp:8080</div>
      <div className="boot-bar">
        <i />
      </div>
    </div>
  )
}
