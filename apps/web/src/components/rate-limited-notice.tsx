import { Button } from "@workspace/ui/components/button"
import { RotateCwIcon } from "lucide-react"
import { useTranslation } from "react-i18next"

type RateLimitedNoticeProps = {
  isRetrying: boolean
  onRetry: () => void
}

/** Stands in for a page whose data the API refused because the user made too many requests. */
export function RateLimitedNotice({
  isRetrying,
  onRetry,
}: RateLimitedNoticeProps) {
  const { t } = useTranslation()

  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-4 p-10 text-center">
      <div>
        <h1 className="font-heading text-xl font-semibold">
          {t("errors.rate_limited.title")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("errors.rate_limited.description")}
        </p>
      </div>
      <Button variant="outline" disabled={isRetrying} onClick={onRetry}>
        {t("errors.route.retry")}
        <RotateCwIcon className="size-4" />
      </Button>
    </section>
  )
}
