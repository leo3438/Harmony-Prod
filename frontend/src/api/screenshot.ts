import api from './client'

export async function getVmScreenshot(
  clusterId: string,
  node: string,
  vmid: number,
): Promise<string> {
  try {
    const resp = await api.get<{ screenshot: string; demo: boolean }>(
      `/clusters/${clusterId}/nodes/${node}/qemu/${vmid}/screenshot`,
    )
    return resp.data.screenshot
  } catch {
    // Demo fallback: 1x1 dark PNG
    return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  }
}
