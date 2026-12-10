declare module '@novnc/novnc' {
  export default class RFB extends EventTarget {
    constructor(target: HTMLElement, channel: WebSocket, options?: { credentials?: { password: string } })
    scaleViewport: boolean
    disconnect(): void
    focus(): void
    sendCtrlAltDel(): void
    clipboardPasteFrom(text: string): void
  }
}
