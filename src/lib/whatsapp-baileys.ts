import QRCode from 'qrcode';
import pino from 'pino';
import path from 'path';
import fs from 'fs';
import os from 'os';
import makeWASocket, {
  DisconnectReason,
  initAuthCreds,
  BufferJSON,
  proto,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import { getSupabaseAdmin } from '@/lib/supabase-server';

// Detecta ambiente serverless (Vercel / Lambda), onde containers congelam entre requisições
const IS_SERVERLESS = Boolean(
  process.env.VERCEL ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.VERCEL_ENV
);

// Tipos para estado interno do WhatsApp
export type WaStatus = 'DESCONECTADO' | 'CONECTANDO' | 'QR_PRONTO' | 'CONECTADO' | 'ERRO';

type WaGlobalState = {
  sock: any | null;
  status: WaStatus;
  qrRaw: string | null;
  qrCodeDataUrl: string | null;
  qrGeradoEm: number;
  numeroConectado: string | null;
  nomeConectado: string | null;
  ultimoErro: string | null;
  saveTimeout: any | null;
  flushSave: (() => Promise<void>) | null;
  waVersion?: [number, number, number] | null;
  waVersionFetchedAt?: number;
};

// Mantém estado global na memória do processo Node.js entre hot reloads
const globalKey = Symbol.for('ana_melo_whatsapp_baileys_state_v3');
const globalAny = global as any;

if (!globalAny[globalKey]) {
  globalAny[globalKey] = {
    sock: null,
    status: 'DESCONECTADO',
    qrRaw: null,
    qrCodeDataUrl: null,
    qrGeradoEm: 0,
    numeroConectado: null,
    nomeConectado: null,
    ultimoErro: null,
    saveTimeout: null,
    flushSave: null,
  };
}

const waState: WaGlobalState = globalAny[globalKey];

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getAuthFilePath(): string {
  try {
    const localPath = path.join(process.cwd(), 'whatsapp_auth.json');
    fs.accessSync(process.cwd(), fs.constants.W_OK);
    return localPath;
  } catch {
    return path.join(os.tmpdir(), 'ana_melo_wa_auth.json');
  }
}

/**
 * Verifica se um socket Baileys está realmente aberto (evita usar sockets "zumbis" após freeze)
 */
function isSocketOpen(sock: any): boolean {
  if (!sock) return false;
  try {
    const ws = sock.ws;
    if (!ws) return false;
    if (typeof ws.isOpen === 'boolean') return ws.isOpen;
    if (typeof ws.readyState === 'number') return ws.readyState === 1;
    // Fallback para implementações internas do Baileys
    const inner = ws.socket;
    if (inner && typeof inner.readyState === 'number') return inner.readyState === 1;
    return true;
  } catch {
    return false;
  }
}

/**
 * Fecha apenas a conexão WebSocket local SEM fazer logout do aparelho e SEM apagar credenciais.
 * Essencial no ambiente serverless para evitar conflito 440 e sockets congelados.
 */
function fecharSocketSemDeslogar(sock: any) {
  if (!sock) return;
  try {
    sock.ev?.removeAllListeners?.();
  } catch {}
  try {
    if (typeof sock.ws?.close === 'function') {
      sock.ws.close();
    } else if (typeof sock.end === 'function') {
      sock.end(undefined);
    }
  } catch {}
}

/**
 * Verifica se um JSON de auth realmente contém um aparelho pareado (creds.me)
 */
function extrairDadosSessaoSalva(jsonStr: string | null | undefined): {
  valida: boolean;
  numero: string | null;
  nome: string | null;
} {
  if (!jsonStr) return { valida: false, numero: null, nome: null };
  try {
    const parsed = JSON.parse(jsonStr);
    const me = parsed?.creds?.me;
    if (!me || !me.id) {
      return { valida: false, numero: null, nome: null };
    }
    const numero = String(me.id).split(':')[0].split('@')[0] || null;
    const nome = me.name ? String(me.name) : null;
    return { valida: true, numero, nome };
  } catch {
    return { valida: false, numero: null, nome: null };
  }
}

/**
 * Lê credenciais persistidas localmente (disco / tmp)
 */
export function getWhatsappAuth(): { json: string | null; updatedAt: number } | null {
  try {
    const localPath = getAuthFilePath();
    if (fs.existsSync(localPath)) {
      const content = fs.readFileSync(localPath, 'utf-8');
      if (content && content.trim().startsWith('{')) {
        return JSON.parse(content);
      }
    }
    const tmpPath = path.join(os.tmpdir(), 'ana_melo_wa_auth.json');
    if (fs.existsSync(tmpPath)) {
      const content = fs.readFileSync(tmpPath, 'utf-8');
      if (content && content.trim().startsWith('{')) {
        return JSON.parse(content);
      }
    }
  } catch (err: any) {
    console.warn('[WhatsApp Auth] Aviso ao ler credenciais salvas em disco:', err?.message);
  }
  return null;
}

/**
 * Lê credenciais persistidas.
 * Quando o Supabase Admin (service_role) está configurado, o Supabase é SEMPRE a fonte de verdade
 * para evitar que containers serverless diferentes usem chaves Signal desatualizadas do /tmp!
 */
export async function getWhatsappAuthAsync(): Promise<{ json: string | null; updatedAt: number } | null> {
  const db = getSupabaseAdmin();

  if (db) {
    try {
      const { data, error } = await db
        .from('whatsapp_sessions')
        .select('session_json, updated_at')
        .eq('id', 'default')
        .maybeSingle();

      if (error) {
        console.warn('[WhatsApp Auth] Erro ao consultar whatsapp_sessions no Supabase:', error.message);
      } else if (data && data.session_json) {
        const authObj = {
          json: String(data.session_json),
          updatedAt: data.updated_at ? new Date(data.updated_at).getTime() : Date.now(),
        };
        try {
          fs.writeFileSync(getAuthFilePath(), JSON.stringify(authObj), 'utf-8');
        } catch {}
        return authObj;
      } else {
        // Banco respondeu sem sessão salva: em serverless não confiar em /tmp velho
        if (IS_SERVERLESS) {
          return null;
        }
      }
    } catch (err: any) {
      console.warn('[WhatsApp Auth] Exceção ao ler sessão no Supabase:', err?.message);
    }
  }

  // Fallback para disco local (desenvolvimento local ou se Supabase estiver sem service_role)
  const local = getWhatsappAuth();
  if (local && local.json) {
    return local;
  }

  return null;
}

/**
 * Salva credenciais persistidas no disco/tmp E no Supabase (fonte permanente na Vercel)
 */
export async function salvarWhatsappAuth(authObj: { json: string; updatedAt: number }): Promise<{
  savedToCloud: boolean;
  cloudError?: string;
}> {
  try {
    const content = JSON.stringify(authObj);
    const mainPath = getAuthFilePath();
    fs.writeFileSync(mainPath, content, 'utf-8');

    try {
      const tmpPath = path.join(os.tmpdir(), 'ana_melo_wa_auth.json');
      if (tmpPath !== mainPath) {
        fs.writeFileSync(tmpPath, content, 'utf-8');
      }
    } catch {}
  } catch (err: any) {
    console.warn('[WhatsApp Auth] Aviso ao salvar credenciais em disco:', err?.message);
  }

  const db = getSupabaseAdmin();
  if (!db) {
    if (IS_SERVERLESS) {
      const msg = 'Variável SUPABASE_SERVICE_ROLE_KEY não configurada na Vercel — sessão não pode ser salva na nuvem.';
      console.error('[WhatsApp Auth]', msg);
      return { savedToCloud: false, cloudError: msg };
    }
    return { savedToCloud: false };
  }

  if (authObj.json) {
    try {
      const { error } = await db.from('whatsapp_sessions').upsert(
        {
          id: 'default',
          session_json: authObj.json,
          updated_at: new Date(authObj.updatedAt || Date.now()).toISOString(),
        },
        { onConflict: 'id' }
      );
      if (error) {
        console.error('[WhatsApp Auth] Erro ao salvar sessão no Supabase:', error.message);
        return { savedToCloud: false, cloudError: error.message };
      }
      return { savedToCloud: true };
    } catch (err: any) {
      console.error('[WhatsApp Auth] Exceção ao salvar sessão no Supabase:', err?.message);
      return { savedToCloud: false, cloudError: err?.message };
    }
  }

  return { savedToCloud: false };
}

/**
 * Limpa credenciais salvas ao desconectar explicitamente
 */
export async function limparWhatsappAuth() {
  try {
    const mainPath = getAuthFilePath();
    if (fs.existsSync(mainPath)) {
      fs.unlinkSync(mainPath);
    }
    const tmpPath = path.join(os.tmpdir(), 'ana_melo_wa_auth.json');
    if (fs.existsSync(tmpPath)) {
      fs.unlinkSync(tmpPath);
    }
  } catch (err: any) {
    console.warn('[WhatsApp Auth] Aviso ao limpar credenciais em disco:', err?.message);
  }

  const db = getSupabaseAdmin();
  if (db) {
    try {
      const { error } = await db.from('whatsapp_sessions').delete().eq('id', 'default');
      if (error) {
        console.warn('[WhatsApp Auth] Erro ao limpar sessão no Supabase:', error.message);
      }
    } catch (err: any) {
      console.warn('[WhatsApp Auth] Aviso ao limpar sessão no Supabase:', err?.message);
    }
  }
}

/**
 * Normaliza número de telefone brasileiro para formato WhatsApp internacional
 */
export function normalizarNumeroWhatsApp(valor: string): string {
  if (!valor) return '';
  let digitos = String(valor).replace(/\D+/g, '');
  digitos = digitos.replace(/^0+/, '');
  if (!digitos || digitos.length < 10) return '';
  // Se tiver 10 ou 11 dígitos (DDD + Número no Brasil), adiciona o DDI 55
  if (digitos.length === 10 || digitos.length === 11) {
    digitos = '55' + digitos;
  }
  return digitos;
}

/**
 * Gera variantes brasileiras (com e sem o 9º dígito) para resolver corretamente contas antigas (ex: DDD 44)
 */
function gerarCandidatosNumeroBR(numeroLimpo: string): string[] {
  const candidatos = [numeroLimpo];
  if (numeroLimpo.startsWith('55')) {
    if (numeroLimpo.length === 13 && numeroLimpo[4] === '9') {
      // 55 + DDD(2) + 9 + 8 dígitos -> tenta também sem o 9º dígito
      candidatos.push(numeroLimpo.slice(0, 4) + numeroLimpo.slice(5));
    } else if (numeroLimpo.length === 12) {
      // 55 + DDD(2) + 8 dígitos -> tenta também com o 9º dígito
      candidatos.push(numeroLimpo.slice(0, 4) + '9' + numeroLimpo.slice(4));
    }
  }
  return Array.from(new Set(candidatos));
}

/**
 * Detecta se o erro é de conexão/socket fechado (elegível para reconexão e nova tentativa automática)
 */
function isErroDeConexao(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('connection closed') ||
    msg.includes('stream errored') ||
    msg.includes('timed out') ||
    msg.includes('socket') ||
    msg.includes('not connected') ||
    msg.includes('precondition required') ||
    msg.includes('conflict') ||
    msg.includes('econnreset')
  );
}

/**
 * Busca a versão mais recente do WhatsApp Web com cache de 6 horas (evita erro 405)
 */
async function obterVersaoWhatsAppWeb(): Promise<[number, number, number] | undefined> {
  const sixHoursMs = 6 * 60 * 60 * 1000;
  if (
    waState.waVersion &&
    waState.waVersionFetchedAt &&
    Date.now() - waState.waVersionFetchedAt < sixHoursMs
  ) {
    return waState.waVersion;
  }
  try {
    const latest = await fetchLatestBaileysVersion();
    if (latest?.version) {
      waState.waVersion = latest.version;
      waState.waVersionFetchedAt = Date.now();
      return latest.version;
    }
  } catch (verErr: any) {
    console.warn('[WhatsApp] Aviso ao buscar versão mais recente do WA Web:', verErr?.message);
  }
  return waState.waVersion || undefined;
}

/**
 * Cria AuthState serializado com BufferJSON e fila sequencial de persistência (sem race conditions)
 */
async function criarAuthStateCustomizado() {
  const rawSalvo = await getWhatsappAuthAsync();
  let parsed: any = null;

  if (rawSalvo && typeof rawSalvo === 'object' && rawSalvo.json) {
    try {
      parsed = JSON.parse(rawSalvo.json, BufferJSON.reviver);
    } catch (e: any) {
      console.warn('[WhatsApp] Aviso ao restaurar sessão salva:', e?.message);
    }
  }

  const creds = parsed && parsed.creds ? parsed.creds : initAuthCreds();
  const keys = parsed && parsed.keys ? parsed.keys : {};
  let saveChain: Promise<{ savedToCloud: boolean; cloudError?: string }> = Promise.resolve({
    savedToCloud: false,
  });
  let debounceTimer: any = null;

  const persistirAgora = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }

    saveChain = saveChain
      .catch(() => ({ savedToCloud: false }))
      .then(async () => {
        try {
          if (keys['pre-key'] && Object.keys(keys['pre-key']).length > 40) {
            const todas = Object.keys(keys['pre-key']);
            const remover = todas.slice(0, todas.length - 40);
            remover.forEach((k) => delete keys['pre-key'][k]);
          }
          const serializado = JSON.stringify({ creds, keys }, BufferJSON.replacer);
          return await salvarWhatsappAuth({ json: serializado, updatedAt: Date.now() });
        } catch (e: any) {
          console.warn('[WhatsApp] Aviso ao serializar auth state:', e?.message);
          return { savedToCloud: false, cloudError: e?.message };
        }
      });

    return saveChain;
  };

  return {
    state: {
      creds,
      keys: {
        get: async (type: string, ids: string[]) => {
          const data: any = {};
          for (const id of ids) {
            let value = keys[type] ? keys[type][id] : undefined;
            if (value && type === 'app-state-sync-key' && proto?.Message?.AppStateSyncKeyData) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            }
            if (value) {
              data[id] = value;
            }
          }
          return data;
        },
        set: async (data: any) => {
          for (const category in data) {
            if (!keys[category]) keys[category] = {};
            for (const id in data[category]) {
              const value = data[category][id];
              if (value) {
                keys[category][id] = value;
              } else {
                delete keys[category][id];
              }
            }
          }
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            void persistirAgora();
          }, 400);
        },
      },
    },
    saveCreds: async () => {
      return persistirAgora();
    },
    temCredenciaisSalvas: Boolean(parsed && parsed.creds && parsed.creds.me),
  };
}

/**
 * Consulta no WhatsApp o JID real da conta brasileira (testando automaticamente com e sem o 9º dígito).
 * Propaga erros de conexão para que o retry possa reconectar com um socket limpo.
 */
async function resolverJidParaNumero(sock: any, numeroLimpo: string): Promise<string> {
  const candidatos = gerarCandidatosNumeroBR(numeroLimpo);
  try {
    const results = await sock.onWhatsApp(...candidatos);
    if (Array.isArray(results)) {
      const encontrado = results.find((r: any) => r && r.exists && r.jid);
      if (encontrado?.jid) {
        return encontrado.jid;
      }
    }
  } catch (e: unknown) {
    if (isErroDeConexao(e)) {
      throw e;
    }
    console.warn(
      '[WhatsApp] Consulta onWhatsApp falhou, usando jid padrão:',
      e instanceof Error ? e.message : e
    );
  }
  return `${numeroLimpo}@s.whatsapp.net`;
}

/**
 * Inicia ou retoma a conexão direta via Baileys com o WhatsApp (usado localmente ou pelo endpoint /qr legado)
 */
export async function iniciarConexaoWhatsApp({
  forcarNovoQr = false,
  timeoutMs = 12000,
}: {
  forcarNovoQr?: boolean;
  timeoutMs?: number;
} = {}) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const makeWASocketFn: any = (makeWASocket as any)?.default || makeWASocket;

  if (forcarNovoQr) {
    fecharSocketSemDeslogar(waState.sock);
    waState.sock = null;
    waState.status = 'DESCONECTADO';
    waState.qrRaw = null;
    waState.qrCodeDataUrl = null;
    waState.numeroConectado = null;
    await limparWhatsappAuth();
  }

  // Se já estiver conectado com socket realmente aberto, retorna status atual
  if (waState.sock && waState.status === 'CONECTADO' && isSocketOpen(waState.sock)) {
    return obterStatusWhatsApp();
  }

  // Se o QR Code atual foi gerado há menos de 40 segundos com socket aberto, reutiliza
  if (
    waState.sock &&
    isSocketOpen(waState.sock) &&
    waState.status === 'QR_PRONTO' &&
    waState.qrCodeDataUrl &&
    Date.now() - waState.qrGeradoEm < 40000
  ) {
    return obterStatusWhatsApp();
  }

  const { state, saveCreds } = await criarAuthStateCustomizado();
  waState.flushSave = async () => {
    await saveCreds();
  };

  fecharSocketSemDeslogar(waState.sock);
  waState.sock = null;
  waState.status = 'CONECTANDO';
  waState.ultimoErro = null;

  const waVersion = await obterVersaoWhatsAppWeb();
  const logger = pino({ level: 'silent' });
  const sock = makeWASocketFn({
    ...(waVersion ? { version: waVersion } : {}),
    auth: state,
    logger,
    printQRInTerminal: false,
    qrTimeout: 60000,
    browser: ['Ana Melo Confeitaria', 'Chrome', '124.0.0'],
    syncFullHistory: false,
    markOnlineOnConnect: false,
    connectTimeoutMs: 20000,
    defaultQueryTimeoutMs: 20000,
  });

  waState.sock = sock;

  const aguardarEvento = new Promise<void>((resolve) => {
    const timer = setTimeout(() => resolve(), timeoutMs);

    sock.ev.on('creds.update', async () => {
      await saveCreds();
    });

    sock.ev.on('connection.update', async (update: any) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        waState.qrRaw = qr;
        waState.qrGeradoEm = Date.now();
        waState.status = 'QR_PRONTO';
        try {
          waState.qrCodeDataUrl = await QRCode.toDataURL(qr, {
            width: 320,
            margin: 2,
            color: { dark: '#2E1609', light: '#FFFFFF' },
          });
        } catch (err: any) {
          console.error('[WhatsApp] Erro ao converter QR em imagem:', err?.message);
        }
        clearTimeout(timer);
        resolve();
      }

      if (connection === 'open') {
        waState.status = 'CONECTADO';
        waState.qrRaw = null;
        waState.qrCodeDataUrl = null;
        const meId = sock.user?.id ? String(sock.user.id).split(':')[0].split('@')[0] : '';
        waState.numeroConectado = meId || 'WhatsApp Conectado';
        waState.nomeConectado = sock.user?.name || 'Ana Melo Confeitaria';
        await saveCreds();
        clearTimeout(timer);
        resolve();
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode || 0;
        const foiDeslogado = statusCode === DisconnectReason.loggedOut || statusCode === 401;

        if (foiDeslogado) {
          console.log('[WhatsApp] Sessão desconectada pelo aparelho (401). Limpando credenciais.');
          waState.sock = null;
          waState.status = 'DESCONECTADO';
          waState.numeroConectado = null;
          await limparWhatsappAuth();
          clearTimeout(timer);
          resolve();
          return;
        }

        if (statusCode === 405) {
          waState.waVersion = null;
          waState.waVersionFetchedAt = 0;
        }

        console.log(`[WhatsApp] Socket fechado (código ${statusCode}). Preservando credenciais salvas.`);
        waState.sock = null;
        waState.status = 'DESCONECTADO';
        clearTimeout(timer);
        resolve();

        // Apenas em servidor persistente (local) reconecta automaticamente em background
        if (!IS_SERVERLESS) {
          setTimeout(() => {
            if (waState.status !== 'CONECTADO') {
              iniciarConexaoWhatsApp({ forcarNovoQr: false, timeoutMs: 8000 }).catch(() => {});
            }
          }, 1500);
        }
      }
    });
  });

  await aguardarEvento;
  return obterStatusWhatsApp();
}

/**
 * Obtém o status da conexão do WhatsApp.
 * Em ambiente serverless (Vercel), consulta apenas a sessão salva no Supabase (NUNCA abre socket em polling
 * para evitar conflito 440 com envios reais!).
 */
export async function obterStatusWhatsApp() {
  const authSalva = await getWhatsappAuthAsync();
  const infoSessao = extrairDadosSessaoSalva(authSalva?.json);
  const possuiSessaoSalva = infoSessao.valida;

  const numeroSalvo = infoSessao.numero || waState.numeroConectado;
  const nomeSalvo = infoSessao.nome || waState.nomeConectado || 'Ana Melo Confeitaria';

  const socketVivoLocal = !IS_SERVERLESS && waState.status === 'CONECTADO' && isSocketOpen(waState.sock);

  // Apenas em servidor persistente local reconecta em background se houver sessão salva sem socket vivo
  if (
    !IS_SERVERLESS &&
    possuiSessaoSalva &&
    !socketVivoLocal &&
    waState.status !== 'CONECTANDO' &&
    waState.status !== 'QR_PRONTO'
  ) {
    iniciarConexaoWhatsApp({ forcarNovoQr: false, timeoutMs: 5000 }).catch(() => {});
  }

  const isConectado = socketVivoLocal || (possuiSessaoSalva && waState.status !== 'QR_PRONTO');
  const qr = isConectado ? null : waState.qrCodeDataUrl;

  return {
    success: true,
    status: isConectado ? 'CONECTADO' : waState.status === 'QR_PRONTO' ? 'QR_PRONTO' : 'DESCONECTADO',
    connected: isConectado,
    conectado: isConectado,
    possuiSessaoSalva,
    qrCode: qr,
    qrCodeDataUrl: qr,
    numeroConectado: isConectado ? numeroSalvo || 'WhatsApp Pareado' : null,
    nomeConectado: nomeSalvo,
    ultimoErro: waState.ultimoErro || null,
  };
}

/**
 * Desconecta o WhatsApp e apaga a sessão
 */
export async function desconectarWhatsApp() {
  try {
    if (waState.sock) {
      if (isSocketOpen(waState.sock)) {
        await Promise.race([waState.sock.logout().catch(() => {}), sleep(3000)]);
      }
      fecharSocketSemDeslogar(waState.sock);
    }
  } catch {}

  waState.sock = null;
  waState.status = 'DESCONECTADO';
  waState.qrRaw = null;
  waState.qrCodeDataUrl = null;
  waState.numeroConectado = null;

  await limparWhatsappAuth();

  return obterStatusWhatsApp();
}

/**
 * Abre uma conexão efêmera limpa usando as credenciais persistidas no Supabase (ideal para Serverless/retry).
 * Trata automaticamente reinício 515 e identifica 401 (deslogado no celular).
 */
async function abrirSocketAutenticadoFresco(timeoutMs = 16000): Promise<{
  sock: any;
  saveCreds: () => Promise<{ savedToCloud: boolean; cloudError?: string }>;
}> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const makeWASocketFn: any = (makeWASocket as any)?.default || makeWASocket;

  const { state, saveCreds, temCredenciaisSalvas } = await criarAuthStateCustomizado();
  if (!temCredenciaisSalvas) {
    throw new Error(
      'Nenhum WhatsApp pareado. Vá em Configurações e escaneie o QR Code para conectar o aparelho.'
    );
  }

  const waVersion = await obterVersaoWhatsAppWeb();

  const tentarAbrir = (tentativaRestante: number): Promise<any> =>
    new Promise((resolve, reject) => {
      let settled = false;
      const logger = pino({ level: 'silent' });
      const sock = makeWASocketFn({
        ...(waVersion ? { version: waVersion } : {}),
        auth: state,
        logger,
        printQRInTerminal: false,
        browser: ['Ana Melo Confeitaria', 'Chrome', '124.0.0'],
        syncFullHistory: false,
        markOnlineOnConnect: false,
        connectTimeoutMs: 18000,
        defaultQueryTimeoutMs: 20000,
      });

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        fecharSocketSemDeslogar(sock);
        reject(
          new Error(
            'Tempo esgotado ao conectar ao WhatsApp. Verifique se o celular do ateliê está com internet.'
          )
        );
      }, timeoutMs);

      sock.ev.on('creds.update', async () => {
        await saveCreds();
      });

      sock.ev.on('connection.update', async (update: any) => {
        if (settled) return;
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          // WhatsApp pediu novo QR: significa que a sessão foi encerrada no aparelho
          settled = true;
          clearTimeout(timer);
          fecharSocketSemDeslogar(sock);
          await limparWhatsappAuth();
          reject(
            new Error(
              'A sessão do WhatsApp expirou ou foi desconectada no celular. Escaneie o QR Code novamente em Configurações.'
            )
          );
          return;
        }

        if (connection === 'open') {
          settled = true;
          clearTimeout(timer);
          await saveCreds();
          resolve(sock);
          return;
        }

        if (connection === 'close') {
          const statusCode = lastDisconnect?.error?.output?.statusCode || 0;
          const foiDeslogado = statusCode === DisconnectReason.loggedOut || statusCode === 401;

          if (foiDeslogado) {
            settled = true;
            clearTimeout(timer);
            fecharSocketSemDeslogar(sock);
            await limparWhatsappAuth();
            reject(
              new Error(
                'O WhatsApp foi desconectado no celular (sessão encerrada). Escaneie o QR Code novamente em Configurações.'
              )
            );
            return;
          }

          if (statusCode === 405) {
            waState.waVersion = null;
            waState.waVersionFetchedAt = 0;
          }

          settled = true;
          clearTimeout(timer);
          fecharSocketSemDeslogar(sock);

          if (tentativaRestante > 0) {
            await saveCreds().catch(() => {});
            await sleep(700);
            tentarAbrir(tentativaRestante - 1).then(resolve).catch(reject);
            return;
          }

          reject(
            new Error(
              `Conexão com o WhatsApp interrompida (código ${statusCode || 'closed'}). Tente novamente em alguns segundos.`
            )
          );
        }
      });
    });

  const sock = await tentarAbrir(2);
  return { sock, saveCreds };
}

/**
 * Executa uma operação de envio (texto ou PDF) com garantia de socket vivo,
 * persistência das chaves Signal no Supabase e retry automático se ocorrer Connection Closed.
 */
async function executarEnvioComRetry<T>(
  operacao: (sock: any) => Promise<T>
): Promise<T> {
  // Em Serverless (Vercel), abre SEMPRE um socket limpo sob demanda, envia, salva as chaves e fecha sem deslogar.
  // Isso elimina 100% os erros de "Connection Closed" por container congelado e conflito 440!
  if (IS_SERVERLESS) {
    // Fecha qualquer resto de socket congelado na memória do container antes de abrir um novo
    if (waState.sock) {
      fecharSocketSemDeslogar(waState.sock);
      waState.sock = null;
      waState.status = 'DESCONECTADO';
    }

    let ultimoErro: unknown = null;
    for (let tentativa = 1; tentativa <= 2; tentativa++) {
      let sock: any = null;
      let saveCredsFn: (() => Promise<any>) | null = null;
      try {
        const conn = await abrirSocketAutenticadoFresco(18000);
        sock = conn.sock;
        saveCredsFn = conn.saveCreds;

        // Pequena pausa para garantir que a camada de criptografia do socket esteja 100% pronta
        await sleep(300);

        const resultado = await operacao(sock);

        // Aguarda brevemente o recebimento de ACKs/atualização de chaves Signal e persiste no Supabase
        await sleep(900);
        await saveCredsFn().catch(() => {});

        return resultado;
      } catch (err) {
        ultimoErro = err;
        if (saveCredsFn) {
          await saveCredsFn().catch(() => {});
        }
        if (tentativa < 2 && isErroDeConexao(err)) {
          console.warn('[WhatsApp Serverless] Erro transitório de conexão, tentando reconectar...', err);
          fecharSocketSemDeslogar(sock);
          sock = null;
          await sleep(1200);
          continue;
        }
        throw err;
      } finally {
        if (sock) {
          fecharSocketSemDeslogar(sock);
        }
      }
    }

    throw ultimoErro || new Error('Falha ao enviar pelo WhatsApp.');
  }

  // Em servidor persistente local (localhost): reutiliza socket vivo ou reconecta com retry
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    let sock = waState.sock;
    if (!sock || waState.status !== 'CONECTADO' || !isSocketOpen(sock)) {
      fecharSocketSemDeslogar(waState.sock);
      waState.sock = null;
      waState.status = 'DESCONECTADO';

      const conn = await abrirSocketAutenticadoFresco(15000);
      sock = conn.sock;
      waState.sock = sock;
      waState.status = 'CONECTADO';
      waState.flushSave = async () => {
        await conn.saveCreds();
      };
      const meId = sock.user?.id ? String(sock.user.id).split(':')[0].split('@')[0] : '';
      if (meId) waState.numeroConectado = meId;
      if (sock.user?.name) waState.nomeConectado = sock.user.name;

      sock.ev.on('connection.update', (u: any) => {
        if (u?.connection === 'close' && waState.sock === sock) {
          waState.sock = null;
          waState.status = 'DESCONECTADO';
        }
      });
    }

    try {
      const resultado = await operacao(sock);
      if (waState.flushSave) {
        await sleep(400);
        await waState.flushSave().catch(() => {});
      }
      return resultado;
    } catch (err) {
      if (tentativa < 2 && isErroDeConexao(err)) {
        console.warn('[WhatsApp Local] Socket caiu durante envio, reconectando automaticamente...');
        fecharSocketSemDeslogar(waState.sock);
        waState.sock = null;
        waState.status = 'DESCONECTADO';
        await sleep(1000);
        continue;
      }
      throw err;
    }
  }

  throw new Error('Falha ao enviar mensagem pelo WhatsApp.');
}

/**
 * Envia mensagem direta para o WhatsApp do cliente e persiste as chaves atualizadas no Supabase
 */
export async function enviarMensagemWhatsAppDireta(
  telefone: string,
  mensagem: string
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    const cleanPhone = normalizarNumeroWhatsApp(telefone);
    if (!cleanPhone) {
      return {
        success: false,
        error: 'Número de telefone inválido. Informe com DDD (ex: 44999739472).',
      };
    }

    const res = await executarEnvioComRetry(async (sock) => {
      const jid = await resolverJidParaNumero(sock, cleanPhone);
      return await sock.sendMessage(jid, { text: mensagem });
    });

    return {
      success: true,
      messageId: res?.key?.id || 'ok',
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Falha ao enviar mensagem pelo WhatsApp.';
    console.error('[WhatsApp Direct] Erro no envio:', errorMsg);
    return {
      success: false,
      error: errorMsg,
    };
  }
}

/**
 * Envia documento PDF (ex: Proposta de Orçamento) diretamente pelo WhatsApp com legenda opcional
 */
export async function enviarDocumentoWhatsAppDireto(params: {
  telefone: string;
  pdfBuffer: Buffer;
  fileName: string;
  caption?: string;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    const cleanPhone = normalizarNumeroWhatsApp(params.telefone);
    if (!cleanPhone) {
      return {
        success: false,
        error: 'Número de telefone inválido. Informe com DDD (ex: 44999739472).',
      };
    }

    const finalFileName = params.fileName.endsWith('.pdf')
      ? params.fileName
      : `${params.fileName}.pdf`;

    const res = await executarEnvioComRetry(async (sock) => {
      const jid = await resolverJidParaNumero(sock, cleanPhone);
      return await sock.sendMessage(jid, {
        document: params.pdfBuffer,
        mimetype: 'application/pdf',
        fileName: finalFileName,
        caption: params.caption || undefined,
      });
    });

    return {
      success: true,
      messageId: res?.key?.id || 'ok',
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Falha ao enviar PDF pelo WhatsApp.';
    console.error('[WhatsApp Direct PDF] Erro no envio:', errorMsg);
    return {
      success: false,
      error: errorMsg,
    };
  }
}

export type WaPairingStreamEvent =
  | { type: 'qr'; qrCode: string; generatedAt: number }
  | { type: 'pairing'; message: string }
  | { type: 'connected'; numeroConectado: string; nomeConectado: string }
  | { type: 'timeout'; message: string }
  | { type: 'error'; message: string };

/**
 * Mantém a conexão WebSocket do Baileys 100% viva durante toda a leitura do QR Code
 * (fundamental na Vercel Serverless, onde encerrar a requisição congela o socket e faz o QR expirar).
 * Também conclui automaticamente o handshake de reinício (código 515), aguarda a sincronização inicial
 * das chaves criptográficas e persiste tudo no Supabase antes de encerrar o stream!
 */
export async function executarPareamentoWhatsAppAoVivo(params: {
  forcarNovoQr?: boolean;
  maxDurationMs?: number;
  signal?: AbortSignal;
  onEvent: (event: WaPairingStreamEvent) => void;
}): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const makeWASocketFn: any = (makeWASocket as any)?.default || makeWASocket;
  const maxDurationMs = Math.min(56000, Math.max(15000, params.maxDurationMs ?? 54000));

  if (params.forcarNovoQr) {
    fecharSocketSemDeslogar(waState.sock);
    waState.sock = null;
    waState.status = 'DESCONECTADO';
    waState.qrRaw = null;
    waState.qrCodeDataUrl = null;
    waState.numeroConectado = null;
    await limparWhatsappAuth();
  }

  // Se já existe sessão válida salva (e não pediu novo QR), já avisa conectado
  if (!params.forcarNovoQr) {
    const existing = await getWhatsappAuthAsync();
    const info = extrairDadosSessaoSalva(existing?.json);
    if (info.valida) {
      params.onEvent({
        type: 'connected',
        numeroConectado: info.numero || 'WhatsApp Conectado',
        nomeConectado: info.nome || 'Ana Melo Confeitaria',
      });
      return;
    }
  }

  const waVersion = await obterVersaoWhatsAppWeb();

  let finished = false;
  let activeSock: any = null;
  let reconnectCount = 0;

  const stopSocket = () => {
    fecharSocketSemDeslogar(activeSock);
    activeSock = null;
  };

  await new Promise<void>((resolve) => {
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(overallTimer);
      params.signal?.removeEventListener('abort', onAbort);
      resolve();
    };

    const onAbort = () => {
      if (waState.status !== 'CONECTADO') {
        stopSocket();
        waState.sock = null;
        waState.status = 'DESCONECTADO';
        waState.qrRaw = null;
        waState.qrCodeDataUrl = null;
      }
      finish();
    };

    params.signal?.addEventListener('abort', onAbort, { once: true });

    const overallTimer = setTimeout(() => {
      if (waState.status !== 'CONECTADO') {
        stopSocket();
        waState.sock = null;
        waState.status = 'DESCONECTADO';
        waState.qrRaw = null;
        waState.qrCodeDataUrl = null;
        params.onEvent({
          type: 'timeout',
          message: 'Tempo de leitura encerrado. Clique em "Gerar novo QR" para continuar.',
        });
      }
      finish();
    }, maxDurationMs);

    const openSocket = async () => {
      if (finished) return;
      const { state, saveCreds } = await criarAuthStateCustomizado();
      waState.flushSave = async () => {
        await saveCreds();
      };

      if (waState.sock && waState.sock !== activeSock) {
        fecharSocketSemDeslogar(waState.sock);
      }

      waState.status = 'CONECTANDO';
      waState.ultimoErro = null;

      const logger = pino({ level: 'silent' });
      const sock = makeWASocketFn({
        ...(waVersion ? { version: waVersion } : {}),
        auth: state,
        logger,
        printQRInTerminal: false,
        qrTimeout: 60000,
        browser: ['Ana Melo Confeitaria', 'Chrome', '124.0.0'],
        syncFullHistory: false,
        markOnlineOnConnect: false,
        connectTimeoutMs: 20000,
        defaultQueryTimeoutMs: 20000,
      });

      activeSock = sock;
      waState.sock = sock;

      sock.ev.on('creds.update', async () => {
        await saveCreds();
      });

      sock.ev.on('connection.update', async (update: any) => {
        if (finished) return;
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          waState.qrRaw = qr;
          waState.qrGeradoEm = Date.now();
          waState.status = 'QR_PRONTO';
          try {
            const qrDataUrl = await QRCode.toDataURL(qr, {
              width: 320,
              margin: 2,
              color: { dark: '#2E1609', light: '#FFFFFF' },
            });
            waState.qrCodeDataUrl = qrDataUrl;
            params.onEvent({
              type: 'qr',
              qrCode: qrDataUrl,
              generatedAt: waState.qrGeradoEm,
            });
          } catch (err: any) {
            console.error('[WhatsApp Live] Erro ao converter QR:', err?.message);
          }
        }

        if (connection === 'open') {
          const meId = sock.user?.id ? String(sock.user.id).split(':')[0].split('@')[0] : '';
          waState.numeroConectado = meId || 'WhatsApp Conectado';
          waState.nomeConectado = sock.user?.name || 'Ana Melo Confeitaria';
          waState.qrRaw = null;
          waState.qrCodeDataUrl = null;
          waState.status = 'CONECTADO';

          params.onEvent({
            type: 'pairing',
            message: 'WhatsApp pareado! Salvando chaves seguras de sessão...',
          });

          // Aguarda 2.5s para o Baileys receber e gravar todas as chaves iniciais (pre-keys / app-state)
          // antes de finalizar a requisição serverless!
          await saveCreds();
          await sleep(2500);
          const saveResult = await saveCreds();

          if (IS_SERVERLESS && !saveResult.savedToCloud) {
            stopSocket();
            waState.sock = null;
            waState.status = 'DESCONECTADO';
            params.onEvent({
              type: 'error',
              message:
                saveResult.cloudError ||
                'O WhatsApp conectou, mas não foi possível salvar a sessão no Supabase. Verifique SUPABASE_SERVICE_ROLE_KEY e a tabela whatsapp_sessions.',
            });
            finish();
            return;
          }

          // Em serverless, fecha o socket localmente SEM deslogar o aparelho para evitar socket congelado/conflito 440
          if (IS_SERVERLESS) {
            stopSocket();
            waState.sock = null;
          }

          params.onEvent({
            type: 'connected',
            numeroConectado: waState.numeroConectado || 'WhatsApp Conectado',
            nomeConectado: waState.nomeConectado || 'Ana Melo Confeitaria',
          });
          finish();
          return;
        }

        if (connection === 'close') {
          const statusCode = lastDisconnect?.error?.output?.statusCode || 0;
          const foiDeslogado = statusCode === DisconnectReason.loggedOut || statusCode === 401;

          if (foiDeslogado) {
            stopSocket();
            waState.sock = null;
            waState.status = 'DESCONECTADO';
            waState.numeroConectado = null;
            await limparWhatsappAuth();
            params.onEvent({
              type: 'error',
              message: 'Sessão encerrada pelo WhatsApp. Gere um novo QR Code.',
            });
            finish();
            return;
          }

          if (statusCode === 405) {
            waState.waVersion = null;
            waState.waVersionFetchedAt = 0;
          }

          // Código 515 (restartRequired) acontece EXATAMENTE quando o celular lê o QR!
          // Reconecta imediatamente dentro da MESMA execução para concluir a autenticação.
          if (reconnectCount < 4) {
            reconnectCount += 1;
            if (statusCode === 515 || statusCode === DisconnectReason.restartRequired) {
              params.onEvent({
                type: 'pairing',
                message: 'QR Code lido! Finalizando conexão com seu WhatsApp...',
              });
            }
            await saveCreds().catch(() => {});
            stopSocket();
            setTimeout(() => {
              if (!finished) {
                openSocket().catch(() => {
                  params.onEvent({
                    type: 'error',
                    message: 'Falha ao reconectar com o WhatsApp. Tente novamente.',
                  });
                  finish();
                });
              }
            }, 600);
          } else {
            stopSocket();
            waState.sock = null;
            waState.status = 'DESCONECTADO';
            params.onEvent({
              type: 'error',
              message: `Conexão interrompida (código ${statusCode}). Tente gerar um novo QR.`,
            });
            finish();
          }
        }
      });
    };

    openSocket().catch((err) => {
      console.error('[WhatsApp Live] Erro ao abrir socket:', err);
      params.onEvent({
        type: 'error',
        message: 'Não foi possível iniciar a conexão com o WhatsApp.',
      });
      finish();
    });
  });
}
