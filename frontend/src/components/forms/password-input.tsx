import { Eye, EyeOff } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { useLocale } from "@/lib/locale";

export function PasswordInput({
  className,
  ...props
}: Omit<ComponentProps<"input">, "type">) {
  const [visible, show] = useState(false);
  const { t } = useLocale();
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="relative">
      <input
        {...props}
        type={visible ? "text" : "password"}
        className={cn("field pr-12", className)}
      />
      <button
        type="button"
        className="absolute inset-y-0 right-1 my-1 grid w-10 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
        aria-label={t(visible ? "Hide password" : "Show password")}
        aria-controls={props.id}
        onClick={() => show(!visible)}
      >
        <Icon size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
