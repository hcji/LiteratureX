import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Copy, ExternalLink, FolderOpen, Globe, RefreshCw } from 'lucide-react'
import type { BrowserExtensionInstallInfo, BrowserKind, PluginStatus } from '@shared/types'
import { useT } from '../i18n'
import { errorMessage } from '../lib/utils'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from './ui/dialog'

export function BrowserExtensionDialog({
  open,
  onOpenChange,
  status,
  info,
  onRefresh
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  status: PluginStatus | null
  info: BrowserExtensionInstallInfo | null
  onRefresh: () => Promise<void>
}) {
  const { t } = useT()
  const [refreshing, setRefreshing] = useState(false)

  const connected = Boolean(status?.browserExtensionConnected)
  const joinPath = (base: string, part: string): string =>
    `${base}${base.includes('\\') ? '\\' : '/'}${part}`
  const chromePath = info?.chromePath ?? (status ? joinPath(status.browserExtensionPath, 'chrome') : '')
  const firefoxPath = info?.firefoxPath ?? (status ? joinPath(status.browserExtensionPath, 'firefox') : '')
  const chromeDetected = Boolean(info?.detected.chrome)
  const edgeDetected = Boolean(info?.detected.edge)
  const firefoxDetected = Boolean(info?.detected.firefox)
  const firefoxXpiPath = info?.firefoxXpiPath ?? null
  const firefoxSigned = Boolean(firefoxXpiPath)
  const chromiumDetectedLabel = [chromeDetected ? 'Chrome' : null, edgeDetected ? 'Edge' : null]
    .filter(Boolean)
    .join(' · ')

  const copy = async (value: string, message: string): Promise<void> => {
    if (!value) return
    try {
      await window.api.app.copyText(value)
      toast.success(message)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const openBrowser = async (kind: BrowserKind, label: string): Promise<void> => {
    try {
      const result = await window.api.plugins.openBrowser(kind)
      if (!result.opened) {
        toast.error(t('settings.browserExtensionOpenFailed', { browser: label, error: result.error ?? '' }))
        return
      }
      toast.success(t('settings.browserExtensionOpened', { browser: label }))
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const refresh = async (): Promise<void> => {
    setRefreshing(true)
    try {
      await onRefresh()
    } finally {
      setRefreshing(false)
    }
  }

  const openFolder = async (): Promise<void> => {
    try {
      await window.api.plugins.openFolder('browser')
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const installFirefox = async (): Promise<void> => {
    try {
      const result = await window.api.plugins.installFirefoxExtension()
      if (!result.opened) {
        toast.error(
          t('settings.browserExtensionFirefoxInstallFailed', { error: result.error ?? '' })
        )
        return
      }
      toast.success(t('settings.browserExtensionFirefoxInstallOpened'))
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const openGuide = async (): Promise<void> => {
    try {
      await window.api.plugins.openGuide('browser')
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,740px)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Globe size={16} className="text-cyan-600" />
            {t('settings.browserExtensionDialogTitle')}
          </DialogTitle>
          <DialogDescription>{t('settings.browserExtensionDialogDesc')}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
            <div className="flex items-center gap-2 text-[11px]">
              <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              <span className={connected ? 'text-emerald-600' : 'text-muted-foreground'}>
                {connected
                  ? `${t('settings.browserExtensionConnected')}${
                      status?.browserExtensionVersion ? ` · v${status.browserExtensionVersion}` : ''
                    }`
                  : t('settings.browserExtensionWaiting')}
              </span>
            </div>
            <Button variant="ghost" size="xs" onClick={() => void refresh()} disabled={refreshing}>
              <RefreshCw size={11} className={refreshing ? 'animate-spin' : ''} />
              {t('settings.browserExtensionRefreshStatus')}
            </Button>
          </div>

          <div className="rounded-lg border border-border/70 bg-card px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-semibold">Token</div>
              <Button
                variant="outline"
                size="xs"
                onClick={() => void copy(status?.token ?? '', t('settings.tokenCopied'))}
                disabled={!status?.token}
              >
                <Copy size={11} /> {t('settings.copyToken')}
              </Button>
            </div>
            <div className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
              {status?.token ? '••••••••••••••••' : '—'}
            </div>
            <p className="mt-1 text-[10px] text-muted-foreground">{t('settings.browserExtensionGuideHint')}</p>
          </div>

          <BrowserBlock
            title={t('settings.browserExtensionChromeEdge')}
            detected={chromeDetected || edgeDetected}
            detectedText={chromiumDetectedLabel}
            path={chromePath}
            steps={t('settings.browserExtensionChromeSteps')}
            actions={
              <>
                <Button variant="outline" size="xs" onClick={() => void copy(chromePath, t('common.copied'))}>
                  <Copy size={11} /> {t('settings.browserExtensionCopyPath')}
                </Button>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => void openBrowser('chrome', 'Chrome')}
                  disabled={!chromeDetected}
                >
                  <ExternalLink size={11} /> {t('settings.browserExtensionOpenChrome')}
                </Button>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => void openBrowser('edge', 'Edge')}
                  disabled={!edgeDetected}
                >
                  <ExternalLink size={11} /> {t('settings.browserExtensionOpenEdge')}
                </Button>
              </>
            }
          />

          <BrowserBlock
            title={t('settings.browserExtensionFirefox')}
            detected={firefoxDetected}
            path={firefoxXpiPath ?? firefoxPath}
            steps={t(
              firefoxSigned
                ? 'settings.browserExtensionFirefoxSignedSteps'
                : 'settings.browserExtensionFirefoxSteps'
            )}
            actions={
              <>
                {firefoxSigned ? (
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => void installFirefox()}
                    disabled={!firefoxDetected}
                  >
                    <Globe size={11} /> {t('settings.browserExtensionFirefoxInstall')}
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => void copy(firefoxXpiPath ?? firefoxPath, t('common.copied'))}
                >
                  <Copy size={11} />{' '}
                  {t(
                    firefoxSigned
                      ? 'settings.browserExtensionFirefoxCopyXpi'
                      : 'settings.browserExtensionCopyPath'
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => void openBrowser('firefox', 'Firefox')}
                  disabled={!firefoxDetected}
                >
                  <ExternalLink size={11} /> {t('settings.browserExtensionOpenFirefox')}
                </Button>
              </>
            }
          />

          <p className="text-[10px] text-muted-foreground">{t('settings.browserExtensionOldPathHint')}</p>
          {connected ? (
            <p className="text-[10px] text-emerald-600">{t('settings.browserExtensionConnectedHint')}</p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => void openFolder()}>
            <FolderOpen size={12} /> {t('settings.browserExtensionFolder')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void openGuide()}>
            {t('settings.browserGuide')}
          </Button>
          <Button size="sm" onClick={() => onOpenChange(false)}>
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function BrowserBlock({
  title,
  detected,
  detectedText,
  path,
  steps,
  actions
}: {
  title: string
  detected: boolean
  detectedText?: string
  path: string
  steps: string
  actions: ReactNode
}) {
  const { t } = useT()
  return (
    <div className="rounded-lg border border-border/70 bg-card px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-semibold">{title}</div>
        <Badge variant={detected ? 'success' : 'secondary'}>
          {detected
            ? detectedText || t('settings.browserExtensionDetected')
            : t('settings.browserExtensionNotDetected')}
        </Badge>
      </div>
      <div className="mt-1.5 break-all rounded-md bg-muted/40 px-2 py-1 font-mono text-[9px] text-muted-foreground">
        {path || '—'}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">{actions}</div>
      <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">{steps}</p>
    </div>
  )
}
