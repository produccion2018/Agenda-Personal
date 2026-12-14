import { useEffect, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, LogOut, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { changePassword, logoutEverywhere } from "@/functions/auth";
import { changeEmail, getProfile, updateProfile } from "@/functions/settings";
import { deleteFile, uploadFile } from "@/functions/files";
import { errorMessage, qk, useAction, useMe } from "@/lib/api";
import { blobToBase64, resizeImage } from "@/lib/files";
import { formatInstant, localTz } from "@/lib/dates";
import { Avatar } from "@/components/Sidebar";
import { PasswordInput } from "@/views/AuthView";
import { Button, ErrorState, Field, PageHeader, Panel, Spinner } from "@/components/app/kit";

export const Route = createFileRoute("/_app/perfil")({
  head: () => ({ meta: [{ title: "Perfil — Mi Agenda" }] }),
  component: ProfilePage,
});

function ProfilePage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: qk.profile,
    queryFn: () => getProfile(),
  });
  const { data: me } = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({ name: "", phone: "", birthday: "", bio: "" });
  const [email, setEmail] = useState({ email: "", password: "" });
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (data) {
      setForm({
        name: data.profile.name,
        phone: data.profile.phone ?? "",
        birthday: data.profile.birthday ?? "",
        bio: data.profile.bio ?? "",
      });
      setEmail({ email: data.profile.email, password: "" });
    }
  }, [data]);

  const keys = [qk.profile, qk.me];
  const save = useAction(
    () =>
      updateProfile({
        data: {
          name: form.name,
          phone: form.phone || null,
          birthday: form.birthday || null,
          bio: form.bio || null,
        },
      }),
    { invalidate: keys, success: "Perfil actualizado" },
  );
  const saveEmail = useAction(() => changeEmail({ data: email }), {
    invalidate: keys,
    success: "Correo actualizado",
    onSuccess: () => setEmail((e) => ({ ...e, password: "" })),
  });
  const savePw = useAction(() => changePassword({ data: { current: pw.current, next: pw.next } }), {
    success: "Contraseña cambiada. Se cerraron las otras sesiones.",
    onSuccess: () => setPw({ current: "", next: "", confirm: "" }),
  });
  const removeAvatar = useAction(() => deleteFile({ data: { id: data!.profile.avatar_id! } }), {
    invalidate: keys,
    success: "Foto eliminada",
  });
  const outAll = useAction(() => logoutEverywhere(), {
    onSuccess: () => {
      qc.clear();
      void navigate({ to: "/" });
    },
  });

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const blob = await resizeImage(file);
      await uploadFile({
        data: { kind: "avatar", mime: "image/jpeg", base64: await blobToBase64(blob) },
      });
      await Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k })));
      toast.success("Foto actualizada");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  if (isLoading) return <Spinner />;
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />;
  const p = data.profile;

  return (
    <>
      <PageHeader
        icon={UserRound}
        title="Mi perfil"
        subtitle={p.role === "admin" ? "Administrador" : "Miembro"}
      />
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Datos personales">
          <div className="mb-5 flex items-center gap-4">
            <Avatar name={p.name} avatarId={p.avatar_id} size={72} />
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => onPhoto(e.target.files?.[0])}
              />
              <Button
                variant="outline"
                size="sm"
                loading={uploading}
                onClick={() => fileRef.current?.click()}
              >
                <Camera className="h-4 w-4" /> Cambiar foto
              </Button>
              {p.avatar_id && (
                <Button variant="ghost" size="sm" onClick={() => removeAvatar.mutate(undefined)}>
                  <Trash2 className="h-4 w-4" /> Quitar
                </Button>
              )}
            </div>
          </div>
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(undefined);
            }}
          >
            <Field
              label="Nombre"
              className="sm:col-span-2"
              error={form.name.trim().length < 2 ? "Mínimo 2 caracteres" : null}
            >
              <input
                className="field"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                autoComplete="name"
              />
            </Field>
            <Field label="Teléfono">
              <input
                className="field"
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                autoComplete="tel"
              />
            </Field>
            <Field label="Fecha de nacimiento">
              <input
                className="field"
                type="date"
                value={form.birthday}
                onChange={(e) => setForm({ ...form, birthday: e.target.value })}
              />
            </Field>
            <Field label="Sobre mí" className="sm:col-span-2">
              <textarea
                className="field min-h-20"
                value={form.bio}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
              />
            </Field>
            <div className="sm:col-span-2">
              <Button type="submit" loading={save.isPending} disabled={form.name.trim().length < 2}>
                Guardar cambios
              </Button>
            </div>
          </form>
        </Panel>

        <div className="space-y-6">
          <Panel title="Correo electrónico">
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                saveEmail.mutate(undefined);
              }}
            >
              <Field label="Correo">
                <input
                  className="field"
                  type="email"
                  value={email.email}
                  onChange={(e) => setEmail({ ...email, email: e.target.value })}
                  autoComplete="email"
                />
              </Field>
              <Field label="Contraseña actual (para confirmar)">
                <PasswordInput
                  value={email.password}
                  onChange={(v) => setEmail({ ...email, password: v })}
                />
              </Field>
              <Button
                type="submit"
                variant="outline"
                loading={saveEmail.isPending}
                disabled={!email.password || email.email === p.email}
              >
                Cambiar correo
              </Button>
            </form>
          </Panel>

          <Panel title="Contraseña">
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (pw.next.length >= 8 && pw.next === pw.confirm) savePw.mutate(undefined);
              }}
            >
              <PasswordInput
                value={pw.current}
                onChange={(v) => setPw({ ...pw, current: v })}
                placeholder="Contraseña actual"
              />
              <PasswordInput
                value={pw.next}
                onChange={(v) => setPw({ ...pw, next: v })}
                placeholder="Nueva contraseña (mín. 8)"
                autoComplete="new-password"
                showStrength
                error={pw.next && pw.next.length < 8 ? "Mínimo 8 caracteres" : null}
              />
              <PasswordInput
                value={pw.confirm}
                onChange={(v) => setPw({ ...pw, confirm: v })}
                placeholder="Repetir nueva contraseña"
                autoComplete="new-password"
                error={pw.confirm && pw.confirm !== pw.next ? "No coinciden" : null}
              />
              <Button
                type="submit"
                variant="outline"
                loading={savePw.isPending}
                disabled={!pw.current || pw.next.length < 8 || pw.next !== pw.confirm}
              >
                Cambiar contraseña
              </Button>
            </form>
          </Panel>

          <Panel title="Sesiones abiertas" subtitle="Dispositivos donde tu cuenta está iniciada">
            <ul className="space-y-2 text-sm">
              {data.sessions.map((s) => (
                <li key={s.id} className="glass rounded-2xl px-3 py-2">
                  <p className="break-words">{s.user_agent || "Dispositivo desconocido"}</p>
                  <p className="text-xs text-muted-foreground">
                    Inició:{" "}
                    {formatInstant(
                      s.created_at,
                      me?.prefs.timezone ?? localTz(),
                      me?.prefs.date_format,
                    )}
                  </p>
                </li>
              ))}
            </ul>
            <Button
              variant="outline"
              className="mt-3"
              loading={outAll.isPending}
              onClick={() => outAll.mutate(undefined)}
            >
              <LogOut className="h-4 w-4" /> Cerrar sesión en todos los dispositivos
            </Button>
          </Panel>
        </div>
      </div>
    </>
  );
}
