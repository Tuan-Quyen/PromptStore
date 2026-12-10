import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import {
  checkFiles,
  filesToRecord,
  mainContent,
  type GeneratedFile,
} from "@shared/generator";
import { refKey, type LibraryItemInput, type PromptRef } from "@shared/library";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useCategories } from "@/features/categories";
import { RefLabel, usedRefs } from "@/features/library";
import type { PromptInput } from "@/features/prompts/api";
import { useCreatePrompt } from "@/features/prompts/hooks";
import { parseTemplate } from "@/features/prompts/template/template";
import {
  TITLE_MAX,
  TITLE_REQUIRED,
  TITLE_TOO_LONG,
} from "@/features/prompts/schema";
import { toUserMessage } from "@/lib/errors";

/** Select value for "No category" (Radix items cannot be empty); only offered when "Other" is not in the list. */
const NO_CATEGORY = "__none__";

type Props = {
  /** Default title: the result name. */
  name: string;
  /** The CURRENT files (edits included). */
  files: readonly GeneratedFile[];
  /** The session's selected Library items; the ones the text uses are saved as references (LIB-AC23). */
  libraryItems: readonly LibraryItemInput[];
  /** The category Claude suggested (a name, or null/absent for none); preselected when the user has it. */
  category?: string | null;
  /** Mount the dialog only while it is open: its fields reset with it. */
  onClose: () => void;
};

/**
 * Save to store (PROM-AC38, LIB-AC23, AC24): one new prompt row, `content` = the single file's text, `refs` = the
 * selected items whose reference text the CURRENT text uses. Unused items are listed, not stored; mentions of
 * unselected items stay plain text. The create path is the editor's, so the row is the same.
 */
export function SaveToStoreDialog({
  name,
  files,
  libraryItems,
  category,
  onClose,
}: Props) {
  const navigate = useNavigate();
  const create = useCreatePrompt();
  const { status, categories } = useCategories();
  const [title, setTitle] = useState(name);
  const [chosen, setChosen] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [showTitleError, setShowTitleError] = useState(false);
  const busy = useRef(false);

  const other = categories.find((c) => c.is_system);
  const wanted = category?.trim().toLowerCase();
  const suggested = wanted
    ? categories.find(
        (c) => !c.is_system && c.name.trim().toLowerCase() === wanted,
      )
    : undefined;
  const categoryId = chosen ?? suggested?.id ?? other?.id ?? NO_CATEGORY;
  const pending = create.isPending;
  const loadingCategories = status === "seeding" || status === "loading";

  const text = mainContent(filesToRecord(files)) ?? "";
  // Variables in the text mean a template by default; the user can turn it off (STPL).
  const [isTemplate, setIsTemplate] = useState(
    () => parseTemplate(text).length > 0,
  );
  const { used, unused } = useMemo(() => {
    const usedKeys = new Set(usedRefs(text, libraryItems).map(refKey));
    return {
      used: libraryItems.filter((i) => usedKeys.has(refKey(i))),
      unused: libraryItems.filter((i) => !usedKeys.has(refKey(i))),
    };
  }, [text, libraryItems]);

  const trimmed = title.trim();
  const titleError =
    trimmed === ""
      ? TITLE_REQUIRED
      : trimmed.length > TITLE_MAX
        ? TITLE_TOO_LONG
        : null;

  async function save() {
    if (busy.current) return;
    setShowTitleError(true);
    if (titleError) return;
    const record = filesToRecord(files);
    const check = checkFiles(record);
    if (!check.ok) {
      setReason(check.reason);
      return;
    }
    const content = mainContent(record);
    if (content === null) {
      setReason("main file is missing");
      return;
    }
    setReason(null);
    busy.current = true;
    const input: PromptInput = {
      title: trimmed,
      description: "",
      category_id: categoryId === NO_CATEGORY ? null : categoryId,
      is_template: isTemplate,
      content,
      refs: used.map(({ type, plugin, name }): PromptRef => ({
        type,
        plugin,
        name,
      })),
    };
    try {
      const saved = await create.mutateAsync(input);
      toast.success("Saved to store", {
        action: {
          label: "Open",
          onClick: () => void navigate(`/prompts/${saved.id}`),
        },
      });
      onClose();
    } catch (err) {
      toast.error(toUserMessage(err, "Couldn't save to store. Try again.")); // dialog stays, button back
    } finally {
      busy.current = false;
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save to store</DialogTitle>
          <DialogDescription>
            Saves the current prompt as a new item in your store.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="save-title">Title</Label>
            <Input
              id="save-title"
              autoComplete="off"
              value={title}
              readOnly={pending}
              aria-invalid={showTitleError && titleError !== null}
              aria-describedby={
                showTitleError && titleError ? "save-title-error" : undefined
              }
              onChange={(e) => setTitle(e.target.value)}
            />
            {showTitleError && titleError && (
              <p id="save-title-error" className="text-sm text-destructive">
                {titleError}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="save-category">Category</Label>
            <Select
              value={categoryId}
              disabled={pending}
              onValueChange={setChosen}
            >
              <SelectTrigger id="save-category" className="w-full">
                <SelectValue placeholder="Other" />
              </SelectTrigger>
              <SelectContent>
                {!other && (
                  <SelectItem value={NO_CATEGORY}>No category</SelectItem>
                )}
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Switch
                id="save-template"
                checked={isTemplate}
                disabled={pending}
                onCheckedChange={setIsTemplate}
              />
              <Label htmlFor="save-template">Use as template</Label>
            </div>
            <p className="text-sm text-muted-foreground">
              Variables like {"{{name}}"} or {"{{tone|formal}}"} become fields
              when you use the prompt from the list.
            </p>
          </div>
          <div className="flex flex-col gap-2 text-sm">
            {used.length > 0 && (
              <div>
                <p className="font-medium">Saved as references:</p>
                <ul
                  aria-label="Saved as references"
                  className="mt-1 flex flex-col gap-1"
                >
                  {used.map((i) => (
                    <li key={refKey(i)}>
                      <RefLabel reference={i} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {unused.length > 0 && (
              <div className="text-muted-foreground">
                <p className="font-medium">Not used, not saved:</p>
                <ul
                  aria-label="Not used, not saved"
                  className="mt-1 flex flex-col gap-1"
                >
                  {unused.map((i) => (
                    <li key={refKey(i)}>
                      <RefLabel reference={i} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {reason && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>Can't save: {reason}.</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={pending || loadingCategories}
              aria-busy={pending}
            >
              {pending ? "Saving…" : "Save to store"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
