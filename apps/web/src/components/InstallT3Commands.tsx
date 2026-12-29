import { T } from "gt-react";
import { DESKTOP_DOWNLOAD_URL } from "~/branding";
import { cn } from "~/lib/utils";

import { CommandBlock } from "./CommandBlock";

/** Setup steps for another computer: install M3 Code, which brings `t3`, then run `command`. */
export function InstallT3Commands({
  command,
  className,
}: {
  readonly command: string;
  readonly className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)}>
      <p className="text-xs text-muted-foreground">
        <T>
          Install the{" "}
          <a
            className="underline underline-offset-2 hover:text-foreground"
            href={DESKTOP_DOWNLOAD_URL}
            target="_blank"
            rel="noreferrer noopener"
          >
            M3 Code desktop app
          </a>
          . In the app, open Settings → About and install the <code className="font-mono">t3</code>{" "}
          command. Then run:
        </T>
      </p>
      <CommandBlock command={command} />
    </div>
  );
}
