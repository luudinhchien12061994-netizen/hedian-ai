import {
  AssistantResultSchema,
  CareEvaluationSchema,
  EvaluationSchema,
  ClonedSchema,
  DraftSchema,
  EventSchema,
  HealthSchema,
  JobSchema,
  JobStateSchema,
  MapConfigSchema,
  MemberResponseSchema,
  OfficialIsochronesSchema,
  BaselineComparisonSchema,
  PersonalMapSchema,
  PlazaPageSchema,
  PresetsSchema,
  ProfileSchema,
  PublishedSchema,
  QuotaSchema,
  RemoveMemberResponseSchema,
  ResolvedSchema,
  RoomCommandResultSchema,
  RoomSnapshotSchema,
  SessionSchema,
  SeatInvitationSchema, SeatPreviewSchema, DecisionProposalSchema,
  VoteResponseSchema,
  VenueSchema,DecisionSchema,DecisionActionSchema,DecisionRequestSchema,DecisionConsentRequestSchema,AgreementPreviewSchema,FeedbackSchema,EmptySchema,AgreementSchema,AgreementEditSchema,
  type CloneRequest,
  type CreateRoomRequest,
  type Health,
  type Job,
  type JobState,
  type JoinRoomRequest,
  type MapConfig,
  type MemberInput,
  type MemberPatch,
  type MemberResponse,
  type Mode,
  type OfficialIsochrones,
  type BaselineComparison,
  type PersonalMap,
  type PlazaPage,
  type Preset,
  type Profile,
  type PublishRequest,
  type Quota,
  type Resolved,
  type RoomCommandResult,
  type RoomSnapshot,
  type Session,
  type SseEvent,
  type SubmitRequest,
  type Vote,
} from "@hedian/contracts";
import { z } from "zod";

const API_BASE = "/api/v1";
export const McpToolSchema = z.object({name:z.string(),description:z.string(),playgroundSupported:z.boolean(),inputSchema:z.record(z.string(),z.unknown()),example:z.unknown()});
export const McpToolsSchema = z.object({tools:McpToolSchema.array()});
export const PlaygroundListSchema = z.object({jsonrpc:z.literal("2.0"),id:z.union([z.string(),z.number()]),result:z.object({tools:McpToolSchema.array()})});

export class HttpClientError extends Error {
  code: string;
  status: number;
  retryable: boolean;

  constructor(status: number, code: string, message: string, retryable = false) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  init: RequestInit = {},
  idempotencyKey?: string,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  if (idempotencyKey) {
    headers.set("Idempotency-Key", idempotencyKey);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });

  const raw = await res.json().catch(() => null);
  if (!res.ok) {
    const errObj = raw?.error;
    throw new HttpClientError(
      res.status,
      errObj?.code ?? `HTTP_${res.status}`,
      errObj?.message ?? `请求失败 (${res.status})`,
      Boolean(errObj?.retryable),
    );
  }

  return schema.parse(raw);
}

export const api = {
  agree:(room:string,payload:z.infer<typeof AgreementEditSchema>)=>request(`/rooms/${encodeURIComponent(room)}/agreement`,AgreementSchema,{method:'PATCH',body:JSON.stringify(payload)}),
  agreementPreview:(room:string,payload:z.infer<typeof AgreementEditSchema>)=>request(`/rooms/${encodeURIComponent(room)}/agreement/preview`,AgreementPreviewSchema,{method:'POST',body:JSON.stringify(payload)}),
  adjustTime:(room:string,jobId:string,candidateId:string)=>request(`/rooms/${encodeURIComponent(room)}/adjust-time`,EmptySchema,{method:'POST',body:JSON.stringify({jobId,candidateId})}),
  venues:(city:string,keywords:string)=>request('/geo/venues',VenueSchema.array(),{method:'POST',body:JSON.stringify({city,keywords})}),
  decide:(room:string,payload:z.infer<typeof DecisionRequestSchema>)=>request(`/rooms/${encodeURIComponent(room)}/decision`,DecisionSchema,{method:'POST',body:JSON.stringify(payload)}),
  decisionConsent:(room:string,payload:z.infer<typeof DecisionConsentRequestSchema>)=>request(`/rooms/${encodeURIComponent(room)}/decision-consent`,EmptySchema,{method:'POST',body:JSON.stringify(payload)}),
  propose:(room:string,payload:z.infer<typeof DecisionProposalSchema>)=>request(`/rooms/${encodeURIComponent(room)}/proposal`,EmptySchema,{method:'POST',body:JSON.stringify(payload)}),
  navigate:(room:string,payload:z.infer<typeof DecisionActionSchema>)=>request(`/rooms/${encodeURIComponent(room)}/navigation`,EmptySchema,{method:'POST',keepalive:true,body:JSON.stringify(payload)}),
  feedback:(room:string,payload:z.infer<typeof FeedbackSchema>)=>request(`/rooms/${encodeURIComponent(room)}/feedback`,FeedbackSchema,{method:'POST',body:JSON.stringify(payload)}),
  getEvaluation:()=>request('/evaluation',EvaluationSchema),
  getCareEvaluation:()=>request('/evaluation/care',CareEvaluationSchema),
  findShops:(jobId:string,prompt:string,candidateId?:string,signal?:AbortSignal)=>request(`/spatial-computations/${encodeURIComponent(jobId)}/assistant`,AssistantResultSchema,{method:"POST",signal,body:JSON.stringify({prompt,candidateId})}),
  draft:(text:string,model?:boolean)=>request("/drafts/parse",DraftSchema.extend({source:z.enum(["rules","model"])}),{method:"POST",body:JSON.stringify({text,model})}),
  runRoomCommand:(roomId:string,text:string,model?:boolean):Promise<RoomCommandResult>=>request(`/rooms/${encodeURIComponent(roomId)}/command`,RoomCommandResultSchema,{method:"POST",body:JSON.stringify({text,...(model!==undefined?{model}:{})})}),
  playground:(name:string,args:unknown)=>request("/mcp/playground",z.record(z.string(),z.unknown()),{method:"POST",body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}})}),
  getMcpTools:()=>request("/mcp/tools",McpToolsSchema),
  playgroundList:()=>request("/mcp/playground",PlaygroundListSchema,{method:"POST",body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list",params:{}})}),
  getHealth: (): Promise<Health> => request("/health", HealthSchema),
  getQuota: (): Promise<Quota> => request("/health/quota", QuotaSchema),
  getMapConfig: (): Promise<MapConfig> => request("/config/map", MapConfigSchema),

  resolveAddress: (address: string, city?: string): Promise<Resolved> =>
    request("/geo/resolve", ResolvedSchema, {
      method: "POST",
      body: JSON.stringify({ address, ...(city ? { city } : {}) }),
    }),

  listPresets: async (): Promise<Preset[]> => {
    const out = await request("/presets", PresetsSchema);
    return out.items;
  },

  // Without a name the server labels the preset's public-station anchors with demo personas.
  launchPreset: (presetId: string, displayName?: string): Promise<Session> =>
    request(`/presets/${encodeURIComponent(presetId)}/launch`, SessionSchema, {
      method: "POST",
      body: JSON.stringify(displayName ? { displayName } : {}),
    }),

  createRoom: (payload: CreateRoomRequest): Promise<Session> =>
    request("/rooms", SessionSchema, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getRoom: (roomId: string): Promise<RoomSnapshot> =>
    request(`/rooms/${encodeURIComponent(roomId)}`, RoomSnapshotSchema),

  inviteSeat: (room:string,member:string)=>request(`/rooms/${encodeURIComponent(room)}/members/${encodeURIComponent(member)}/invitation`,SeatInvitationSchema,{method:'POST'}),
  revokeSeat: (room:string,member:string)=>request(`/rooms/${encodeURIComponent(room)}/members/${encodeURIComponent(member)}/invitation`,EmptySchema,{method:'DELETE'}),
  previewSeat: (room:string,token:string)=>request(`/rooms/${encodeURIComponent(room)}/claim/preview`,SeatPreviewSchema,{method:'POST',body:JSON.stringify({token})}),
  claimSeat: (room:string,token:string)=>request(`/rooms/${encodeURIComponent(room)}/claim`,SessionSchema,{method:'POST',body:JSON.stringify({token})}),

  joinRoom: (roomId: string, payload: JoinRoomRequest): Promise<Session> =>
    request(`/rooms/${encodeURIComponent(roomId)}/join`, SessionSchema, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  addMember: (roomId: string, payload: MemberInput): Promise<MemberResponse> =>
    request(`/rooms/${encodeURIComponent(roomId)}/members`, MemberResponseSchema, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  patchMember: (
    roomId: string,
    memberId: string,
    payload: MemberPatch,
  ): Promise<MemberResponse> =>
    request(
      `/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberId)}`,
      MemberResponseSchema,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),

  removeMember: (roomId: string, memberId: string) =>
    request(
      `/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberId)}`,
      RemoveMemberResponseSchema,
      { method: "DELETE" },
    ),

  submitVote: (roomId: string, payload: Vote) =>
    request(`/rooms/${encodeURIComponent(roomId)}/votes`, VoteResponseSchema, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  submitCompute: (
    roomId: string,
    payload: SubmitRequest,
    idempotencyKey?: string,
  ): Promise<Job> =>
    request(
      `/rooms/${encodeURIComponent(roomId)}/spatial-computations`,
      JobSchema,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      idempotencyKey,
    ),

  getJob: (jobId: string): Promise<JobState> =>
    request(`/spatial-computations/${encodeURIComponent(jobId)}`, JobStateSchema),

  fetchQianyuIsochrone: (jobId: string): Promise<OfficialIsochrones> =>
    request(
      `/spatial-computations/${encodeURIComponent(jobId)}/qianyu-isochrone`,
      OfficialIsochronesSchema,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    ),

  fetchBaseline: (jobId: string): Promise<BaselineComparison> =>
    request(
      `/spatial-computations/${encodeURIComponent(jobId)}/baseline`,
      BaselineComparisonSchema,
    ),

  fetchQianyuProfile: (jobId: string, candidateId: string): Promise<Profile> =>
    request(
      `/spatial-computations/${encodeURIComponent(jobId)}/qianyu-profile`,
      ProfileSchema,
      {
        method: "POST",
        body: JSON.stringify({ candidateId }),
      },
    ),

  exportPersonalMap: (jobId: string, candidateId: string): Promise<PersonalMap> =>
    request(
      `/spatial-computations/${encodeURIComponent(jobId)}/personal-map`,
      PersonalMapSchema,
      {
        method: "POST",
        body: JSON.stringify({ candidateId }),
      },
    ),

  listPlazaCards: (params: {
    mode?: Mode;
    sort?: "recent" | "fairness" | "popular";
    category?: string;
    limit?: number;
  }): Promise<PlazaPage> => {
    const qs = new URLSearchParams();
    if (params.mode) qs.set("mode", params.mode);
    if (params.sort) qs.set("sort", params.sort);
    if (params.category) qs.set("category", params.category);
    if (params.limit) qs.set("limit", String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request(`/plaza/cards${suffix}`, PlazaPageSchema);
  },

  publishPlazaCard: (payload: PublishRequest, idempotencyKey?: string) =>
    request(
      "/plaza/cards",
      PublishedSchema,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      idempotencyKey,
    ),

  clonePlazaCard: (
    cardId: string,
    payload: CloneRequest,
    idempotencyKey?: string,
  ) =>
    request(
      `/plaza/cards/${encodeURIComponent(cardId)}/clone`,
      ClonedSchema,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      idempotencyKey,
    ),
};

const ROOM_EVENT_NAMES = [
  "room.member_joined",
  "room.member_updated",
  "room.member_revealed",
  "room.member_removed",
  "room.vote_changed",
  "room.agreement_changed",
  "room.consent_changed",
  "room.proposal_changed",
  "room.decision_changed",
  "room.compute_started",
  "room.compute_finished",
  "room.expiring",
  "stream.reset",
] as const;

const COMPUTE_EVENT_NAMES = [
  "compute.accepted",
  "compute.geocoding",
  "compute.candidate_generation",
  "compute.matrix_screening",
  "compute.poi_enrichment",
  "compute.weather_enrichment",
  "compute.qianyu_enrichment",
  "compute.ranking",
  "compute.warning",
  "compute.final",
  "compute.failed",
  "stream.reset",
] as const;

export function subscribeSseStream(
  url: string,
  kind: "room" | "compute",
  onEvent: (ev: SseEvent) => void,
  onError?: () => void,
): () => void {
  const es = new EventSource(url, { withCredentials: true });
  const names = kind === "room" ? ROOM_EVENT_NAMES : COMPUTE_EVENT_NAMES;

  const handler = (raw: MessageEvent) => {
    try {
      const parsed = EventSchema.parse(JSON.parse(raw.data));
      onEvent(parsed);
      if (
        parsed.event === "compute.final" ||
        parsed.event === "compute.failed" ||
        parsed.event === "stream.reset"
      ) {
        es.close();
      }
    } catch {
      // Ignore malformed comment or transient frame
    }
  };

  for (const name of names) {
    es.addEventListener(name, handler as EventListener);
  }
  es.onerror = () => {
    onError?.();
  };

  return () => {
    es.close();
  };
}

export const suggestPlaces=(q:string,city?:string)=>request("/places/suggest?"+new URLSearchParams({q,...(city?{city}:{})}),z.object({items:z.object({name:z.string(),address:z.string(),district:z.string(),coord:z.object({lon:z.number(),lat:z.number(),crs:z.literal("GCJ-02")}),adcode:z.string()}).array()}));
