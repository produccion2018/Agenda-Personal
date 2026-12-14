import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Mic, Plus, Square, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteNote, saveNote, toggleNoteFavorite, type Note } from "@/functions/notes";
import { deleteFile, uploadFile } from "@/functions/files";
import { errorMessage, qk, useAction, useMe } from "@/lib/api";
import { blobToBase64, fileUrl, formatDuration } from "@/lib/files";
import { formatInstant, partsInTz, localTz } from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
  Button,
  CategorySelect,
  ConfirmDialog,
  Field,
  Modal,
  ShareBadge,
  ShareControl,
  Toggle,
  type ShareValue,
} from "@/components/app/kit";

/** Notas personales con grabación de voz real (MediaRecorder) y almacenamiento en el servidor. */

const MAX_MS = 5 * 60_000;
const MAX_BYTES = 3_000_000;

function pickMime() {
  if (typeof MediaRecorder === "undefined") return null;
  const options = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return options.find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
}

/** Grabadora: pide permiso de micrófono, graba y entrega el audio al terminar. */
export function useVoiceRecorder(onDone: (blob: Blob, durationMs: number) => void) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const recRef = useRef<MediaRecorder | null>(null);
  const startRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const cleanup = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    recRef.current?.stream.getTracks().forEach((t) => t.stop());
    recRef.current = null;
    setRecording(false);
  };

  useEffect(() => () => cleanup(), []);

  const start = async () => {
    const mime = pickMime();
    if (mime === null || !navigator.mediaDevices?.getUserMedia) {
      toast.error("Este navegador no permite grabar audio.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      toast.error("No se otorgó permiso para usar el micrófono.");
      return;
    }
    const rec = new MediaRecorder(stream, {
      ...(mime ? { mimeType: mime } : {}),
      audioBitsPerSecond: 48_000,
    });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      const duration = Date.now() - startRef.current;
      const blob = new Blob(chunks, { type: rec.mimeType || mime || "audio/webm" });
      cleanup();
      if (blob.size === 0) {
        toast.error("La grabación quedó vacía.");
      } else if (blob.size > MAX_BYTES) {
        toast.error("La grabación es demasiado larga para guardarla.");
      } else {
        doneRef.current(blob, duration);
      }
    };
    recRef.current = rec;
    startRef.current = Date.now();
    setElapsed(0);
    rec.start(1000);
    setRecording(true);
    timerRef.current = setInterval(() => {
      const ms = Date.now() - startRef.current;
      setElapsed(ms);
      if (ms >= MAX_MS && rec.state === "recording") rec.stop();
    }, 250);
  };

  const stop = () => {
    if (recRef.current?.state === "recording") recRef.current.stop();
  };

  return { recording, elapsed, start, stop };
}

function useUploadAudio() {
  const qc = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const upload = async (noteId: string, blob: Blob, durationMs: number) => {
    setUploading(true);
    try {
      await uploadFile({
        data: {
          kind: "audio",
          noteId,
          mime: blob.type || "audio/webm",
          base64: await blobToBase64(blob),
          durationMs,
        },
      });
      toast.success("Nota de voz guardada");
      await Promise.all([
        qc.invalidateQueries({ queryKey: qk.notes }),
        qc.invalidateQueries({ queryKey: qk.dashboard }),
      ]);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
    }
  };
  return { upload, uploading };
}

export function AudioList({ note, canEdit }: { note: Note; canEdit: boolean }) {
  const del = useAction((id: string) => deleteFile({ data: { id } }), {
    invalidate: [qk.notes],
    success: "Audio eliminado",
  });
  if (!note.attachments.length) return null;
  return (
    <ul className="space-y-2">
      {note.attachments.map((a) => (
        <li key={a.id} className="flex items-center gap-2">
          <audio controls preload="none" src={fileUrl(a.id)!} className="h-10 min-w-0 flex-1" />
          <span className="text-xs text-muted-foreground">{formatDuration(a.duration_ms)}</span>
          {canEdit && (
            <button
              onClick={() => del.mutate(a.id)}
              className="grid h-9 w-9 place-items-center rounded-xl text-muted-foreground hover:text-destructive"
              aria-label="Eliminar audio"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function NoteCard({ note, onEdit }: { note: Note; onEdit: (n: Note) => void }) {
  const { data: me } = useMe();
  const [confirm, setConfirm] = useState(false);
  const canEdit = note.is_owner || note.my_permission === "edit";
  const fav = useAction(
    () => toggleNoteFavorite({ data: { id: note.id, favorite: !note.favorite } }),
    { invalidate: [qk.notes] },
  );
  const del = useAction(() => deleteNote({ data: { id: note.id } }), {
    invalidate: [qk.notes],
    success: "Nota eliminada",
    onSuccess: () => setConfirm(false),
  });
  return (
    <li
      className="glass flex flex-col rounded-2xl p-4"
      style={note.category_color ? { borderTop: `3px solid ${note.category_color}` } : undefined}
    >
      <div className="flex items-start gap-2">
        <button onClick={() => onEdit(note)} className="min-w-0 flex-1 text-left">
          <p className="font-medium">{note.title || "Sin título"}</p>
          <p className="mt-1 line-clamp-4 whitespace-pre-line text-sm text-muted-foreground">
            {note.content}
          </p>
        </button>
        {canEdit && (
          <button
            onClick={() => fav.mutate(undefined)}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl hover:bg-secondary"
            aria-label={note.favorite ? "Quitar de favoritas" : "Marcar como favorita"}
            aria-pressed={note.favorite}
          >
            <Star
              className={cn(
                "h-4 w-4",
                note.favorite ? "fill-warning text-warning" : "text-muted-foreground",
              )}
            />
          </button>
        )}
      </div>
      {note.attachments.length > 0 && (
        <div className="mt-3">
          <AudioList note={note} canEdit={canEdit} />
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        {note.category_name && (
          <span className="rounded-full bg-secondary px-2 py-0.5">{note.category_name}</span>
        )}
        {note.note_date && <span>📅 {note.note_date}</span>}
        <span>
          {formatInstant(note.updated_at, me?.prefs.timezone ?? localTz(), me?.prefs.date_format)}
        </span>
        <ShareBadge item={note} />
        {note.is_owner && (
          <button
            onClick={() => setConfirm(true)}
            className="ml-auto grid h-8 w-8 place-items-center rounded-lg hover:text-destructive"
            aria-label="Eliminar nota"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="¿Eliminar esta nota?"
        text="También se borrarán sus grabaciones."
        onConfirm={() => del.mutate(undefined)}
        loading={del.isPending}
      />
    </li>
  );
}

export function NoteEditor({
  open,
  onOpenChange,
  note,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  note: Note | null;
}) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const make = () => ({
    id: note?.id,
    title: note?.title ?? "",
    content: note?.content ?? "",
    category_id: note?.category_id ?? null,
    favorite: note?.favorite ?? false,
    note_date: note?.note_date ?? "",
    share: {
      enabled: note ? Boolean(note.shared_out) : (me?.prefs.share_by_default ?? false),
      permission: (note?.shared_out as "view" | "edit") ?? "edit",
      userIds: note?.shared_with ?? undefined,
    } as ShareValue,
  });
  const [d, setD] = useState(make);
  const [saving, setSaving] = useState(false);
  const { upload, uploading } = useUploadAudio();
  useEffect(() => {
    if (open) setD(make());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, note]);

  const readOnly = Boolean(note && !note.is_owner && note.my_permission !== "edit");
  const isOwner = !note || note.is_owner;
  // La nota más reciente desde la caché (para ver audios recién subidos)
  const live = (qc.getQueryData<Note[]>(qk.notes) ?? []).find((n) => n.id === d.id) ?? note;

  // Versión con la que se abrió la nota (solo se verifica en el primer guardado)
  const expectedRef = useRef<string | null>(note?.updated_at ?? null);
  useEffect(() => {
    if (open) expectedRef.current = note?.updated_at ?? null;
  }, [open, note]);

  const persist = async () => {
    const expected = expectedRef.current;
    expectedRef.current = null;
    const res = await saveNote({
      data: {
        id: d.id,
        expected_updated_at: expected,
        title: d.title,
        content: d.content,
        category_id: d.category_id,
        favorite: d.favorite,
        note_date: d.note_date || null,
        share: isOwner ? d.share : undefined,
      },
    });
    setD((x) => ({ ...x, id: res.id }));
    return res.id;
  };

  const recorder = useVoiceRecorder(async (blob, ms) => {
    try {
      const id = d.id ?? (await persist());
      await upload(id, blob, ms);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  });

  const submit = async () => {
    if (!d.title.trim() && !d.content.trim() && !live?.attachments.length) {
      toast.error("La nota está vacía.");
      return;
    }
    setSaving(true);
    try {
      await persist();
      toast.success("Nota guardada");
      await Promise.all([
        qc.invalidateQueries({ queryKey: qk.notes }),
        qc.invalidateQueries({ queryKey: qk.dashboard }),
      ]);
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(v) => {
        if (!v && recorder.recording) recorder.stop();
        onOpenChange(v);
      }}
      title={note ? (readOnly ? "Nota compartida" : "Editar nota") : "Nueva nota"}
      description={note && !note.is_owner ? `Compartida por ${note.owner_name}` : undefined}
      wide
      footer={
        readOnly ? (
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button onClick={submit} loading={saving} disabled={recorder.recording || uploading}>
              Guardar
            </Button>
          </>
        )
      }
    >
      <fieldset disabled={readOnly} className="space-y-4">
        <Field label="Título">
          <input
            className="field"
            value={d.title}
            onChange={(e) => setD({ ...d, title: e.target.value })}
            placeholder="Título (opcional)"
          />
        </Field>
        <Field label="Contenido">
          <textarea
            className="field min-h-40"
            value={d.content}
            onChange={(e) => setD({ ...d, content: e.target.value })}
            placeholder="Escribí tu nota…"
          />
        </Field>
        <div>
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Grabaciones de voz
          </span>
          {live && <AudioList note={live} canEdit={!readOnly} />}
          {!readOnly && (
            <div className="mt-2 flex items-center gap-3">
              <Button
                variant={recorder.recording ? "danger" : "outline"}
                onClick={recorder.recording ? recorder.stop : recorder.start}
                disabled={uploading}
              >
                {uploading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : recorder.recording ? (
                  <Square className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
                {uploading
                  ? "Guardando audio…"
                  : recorder.recording
                    ? `Detener (${formatDuration(recorder.elapsed)})`
                    : "Grabar audio"}
              </Button>
              <span className="text-xs text-muted-foreground">Máximo 5 minutos por grabación.</span>
            </div>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Categoría">
            <CategorySelect
              value={d.category_id}
              onChange={(v) => setD({ ...d, category_id: v })}
              disabled={!isOwner}
            />
          </Field>
          <Field label="Asociar a una fecha">
            <input
              type="date"
              className="field"
              value={d.note_date}
              onChange={(e) => setD({ ...d, note_date: e.target.value })}
            />
          </Field>
        </div>
        <Toggle
          checked={d.favorite}
          onChange={(v) => setD({ ...d, favorite: v })}
          label="Favorita"
        />
        {isOwner && <ShareControl value={d.share} onChange={(share) => setD({ ...d, share })} />}
      </fieldset>
    </Modal>
  );
}

/** Panel del dashboard: captura rápida de texto o voz + notas recientes. */
export function QuickNotes({
  recent,
}: {
  recent: { id: string; title: string; content: string; has_audio: boolean }[];
}) {
  const { data: me } = useMe();
  const [text, setText] = useState("");
  const { upload, uploading } = useUploadAudio();
  const add = useAction(
    (content: string) =>
      saveNote({
        data: { title: "", content, favorite: false, category_id: null, note_date: null },
      }),
    {
      invalidate: [qk.notes],
      success: "Nota guardada",
      onSuccess: () => setText(""),
    },
  );
  const recorder = useVoiceRecorder(async (blob, ms) => {
    try {
      const now = partsInTz(new Date(), me?.prefs.timezone ?? localTz());
      const res = await saveNote({
        data: {
          title: `Nota de voz ${now.date} ${now.time}`,
          content: "",
          favorite: false,
          category_id: null,
          note_date: null,
        },
      });
      await upload(res.id, blob, ms);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  });

  return (
    <section className="glass-strong rounded-3xl p-6">
      <header className="mb-4 flex items-center justify-between">
        <div>
          <h3 className="font-display text-lg font-semibold">Notas rápidas</h3>
          <p className="text-sm text-muted-foreground">
            Apuntá ideas al vuelo, por texto o por voz
          </p>
        </div>
        <Link
          to="/notas"
          className="shrink-0 whitespace-nowrap text-xs font-medium text-accent hover:underline"
        >
          Ver todas
        </Link>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) add.mutate(text.trim());
        }}
        className="flex gap-2"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Escribí una idea…"
          aria-label="Nueva nota"
          className="field min-w-0 flex-1"
        />
        <button
          type="submit"
          disabled={add.isPending}
          aria-label="Guardar nota"
          className="gradient-primary grid h-11 w-11 shrink-0 place-items-center rounded-xl text-primary-foreground transition-transform hover:scale-105"
        >
          {add.isPending ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Plus className="h-5 w-5" />
          )}
        </button>
        <button
          type="button"
          onClick={recorder.recording ? recorder.stop : recorder.start}
          disabled={uploading}
          aria-label={recorder.recording ? "Detener grabación" : "Grabar nota de voz"}
          className={cn(
            "grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border transition-colors",
            recorder.recording
              ? "animate-alarm bg-destructive text-destructive-foreground"
              : "bg-secondary/50",
          )}
        >
          {uploading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : recorder.recording ? (
            <Square className="h-5 w-5" />
          ) : (
            <Mic className="h-5 w-5" />
          )}
        </button>
      </form>
      {recorder.recording && (
        <p className="mt-2 text-xs text-accent">
          Grabando {formatDuration(recorder.elapsed)}… tocá el botón para guardar.
        </p>
      )}
      <ul className="mt-4 space-y-2">
        {recent.length === 0 && (
          <li className="text-sm text-muted-foreground">Todavía no hay notas.</li>
        )}
        {recent.map((n) => (
          <li key={n.id}>
            <Link
              to="/notas"
              search={{ open: n.id } as never}
              className="glass flex items-start gap-3 rounded-2xl px-4 py-3 hover:bg-secondary/40"
            >
              <span className="text-xs text-accent" aria-hidden>
                {n.has_audio ? "🎙" : "✎"}
              </span>
              <p className="line-clamp-2 min-w-0 flex-1 text-sm">
                {n.title || n.content || "Nota de voz"}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
