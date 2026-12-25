import { z } from "zod";
export * from "./draft.ts";
export * from "./comparison.ts";

const obj = z.strictObject;
const text = z.string().trim().min(1).max(200);
const id = z.string().min(1).max(128);
const dt = z.iso.datetime({offset:true});
const n = z.number(), int = z.int(), b = z.boolean(), str = z.string();
const minutes = int.min(1).max(240);
export const ModeSchema = z.enum(["heju","hexie"]);
export const TravelModeSchema = z.enum(["driving","transit","walking","bicycling"]);
export const CoordSchema = obj({lon:n.min(-180).max(180),lat:n.min(-90).max(90),crs:z.literal("GCJ-02"),source:z.enum(["amap-js","amap-web-service","amap-mcp","user-text"]).optional()});
const evaluationPoint=obj({name:text,coord:CoordSchema,observedAt:dt.nullable(),maxMinutes:n.nullable(),spreadMinutes:n.nullable(),totalMinutes:n.nullable(),overLimit:int.nullable()});
const count=int.nonnegative();
const evaluationGroup=obj({id:id,city:text,members:obj({station:text,coord:CoordSchema,travelMode:TravelModeSchema,maxMinutes:int.min(60).max(100)}).array().min(3).max(4),
  status:z.enum(["pending","completed","noFeasible","insufficientData","failed"]),reason:str.nullable(),checked:count,feasible:count,
  observedAt:dt.nullable(),top1:evaluationPoint.nullable(),minTotal:evaluationPoint.nullable(),midpoint:evaluationPoint.nullable(),calls:z.record(str,count)});
export const EvaluationSchema=obj({version:z.literal(1),method:str,seed:int,appointment:dt,generatedAt:dt,groups:evaluationGroup.array(),
  qianyuCredits:z.literal(0),amapCalls:count,summary:obj({midpointPairs:count,better:count,tied:count,worse:count,meanMaxSaving:n.nullable(),medianMaxSaving:n.nullable(),
    minTotalPairs:count,extraTotalMinutes:n.nullable(),maxSavingMinutes:n.nullable(),spreadSavingMinutes:n.nullable(),overLimit:obj({top1:count,minTotal:count,midpoint:count,pairedMembers:count})})});
export type Evaluation=z.infer<typeof EvaluationSchema>;
export type EvaluationGroup=z.infer<typeof evaluationGroup>;
export const XYSchema = z.tuple([n,n]);
export const AreaSchema = obj({type:z.literal("MultiPolygon"),coordinates:XYSchema.array().min(4).array().min(1).array()});
export const AnchorSchema = obj({label:text,coord:CoordSchema,city:text.optional(),district:text.optional(),adcode:str.regex(/^\d{6}$/).optional(),precision:z.literal("grid-500m").optional()});
export const CareSchema=z.enum(["elder","child","mobility"]);
export type Care=z.infer<typeof CareSchema>;
export const CARE_RULES={
  elder:{label:"长辈",maxWalk:8,maxTransfers:1,transferPenalty:10,walkWeight:1},
  child:{label:"带娃",maxWalk:10,maxTransfers:1,transferPenalty:8,walkWeight:.7},
  mobility:{label:"行动不便",maxWalk:5,maxTransfers:1,transferPenalty:15,walkWeight:1.5},
} as const;
const careEvaluationWinner=obj({candidateId:id,name:text,elderTransfers:int.nullable(),elderCandidateSideWalkingMinutes:n.nullable(),elderJourneyMinutes:n.nullable().optional(),otherMembersMinutes:n});
const careEvaluationGroup=obj({id,city:text,members:obj({station:text,coord:CoordSchema,travelMode:TravelModeSchema,maxMinutes:int.min(60).max(100),care:CareSchema.optional()}).array().min(3).max(4),
  status:z.enum(["completed","noFeasible","insufficientData","failed"]),reason:str.nullable(),withCare:careEvaluationWinner.nullable(),withoutCare:careEvaluationWinner.nullable(),
  changedWinner:b.nullable(),elderTransfersDelta:int.nullable(),elderCandidateSideWalkingDeltaMinutes:n.nullable(),otherMembersDeltaMinutes:n.nullable()});
export const CareEvaluationSchema=obj({version:z.literal(1),method:str,seed:int,generatedAt:dt,appointment:dt,qianyuCredits:z.literal(0),amapCalls:count,
  careRule:obj({label:text,maxWalk:int,maxTransfers:int,transferPenalty:n,walkWeight:n}),
  groups:careEvaluationGroup.array(),summary:obj({groupCount:count,completedGroups:count,changedWinnerGroups:count,unchangedWinnerGroups:count,
    noFeasibleCareGroups:count,worseForOtherMembersGroups:count,pairedGroups:count,meanElderTransfersChange:n.nullable(),
    meanElderCandidateSideWalkingChangeMinutes:n.nullable(),meanOtherMembersDeltaMinutes:n.nullable(),
    groupComparisons:obj({groupId:id,withCare:obj({transfers:int.nullable(),candidateSideWalkingMinutes:n.nullable(),journeyMinutes:n.nullable()}).nullable(),
      withoutCare:obj({transfers:int.nullable(),candidateSideWalkingMinutes:n.nullable(),journeyMinutes:n.nullable()}).nullable()}).array().optional(),
  })});
export type CareEvaluation=z.infer<typeof CareEvaluationSchema>;
export const PreferencesSchema = obj({categories:text.array().max(20),avoid:text.array().max(20),indoorRequired:b.optional(),accessibility:b.optional(),care:CareSchema.nullish()});
const reveal = z.enum(["hidden","district","grid"]);
const fields = {anchor:AnchorSchema.optional(),travelMode:TravelModeSchema.optional(),maxMinutes:minutes.optional(),hardMaxMinutes:minutes.optional(),preferences:PreferencesSchema.optional(),revealLevel:reveal.optional()};
export const MemberPatchSchema = obj({...fields,displayName:text.optional()}).refine(v=>Object.keys(v).length>0);
export const AddMemberSchema = obj({displayName:text,...fields});
export const JoinRoomSchema = AddMemberSchema.extend({shareToken:id});
export const SeatInvitationSchema=obj({token:id,expiresAt:dt});
export const SeatClaimSchema=obj({token:id});
export const SeatPreviewSchema=obj({displayName:text,travelMode:TravelModeSchema,revealLevel:reveal,expiresAt:dt});
export const SettingsSchema = obj({allowReveal:b,requireVote:b,maxMembers:int.min(2).max(12),expiresInHours:int.min(1).max(168)});
export const CreateRoomSchema = obj({title:text,mode:ModeSchema,creator:AddMemberSchema,initialMembers:z.array(AddMemberSchema).max(11).optional(),settings:SettingsSchema.optional(),departureAt:dt.optional()});
export function meetupHours(departureAt:string,now=Date.now()){
  return Math.max(72,Math.ceil((Date.parse(departureAt)-now)/3600000)+4);
}
export const MemberSchema = obj({memberId:id,displayName:text,role:z.enum(["owner","member"]),travelMode:TravelModeSchema,maxMinutes:minutes.nullable(),hardMaxMinutes:minutes.nullable(),preferences:PreferencesSchema,revealLevel:reveal,anchor:obj({label:text,gridKey:id.optional(),coord:CoordSchema.optional(),city:text.optional(),district:text.optional(),adcode:str.optional(),precision:z.literal("grid-500m").optional()}).nullable()});
export const RoomSchema = obj({roomId:id,title:text,mode:ModeSchema,status:z.enum(["collecting","computing","voting","closed"]),settings:SettingsSchema,createdAt:dt,expiresAt:dt,version:int});
export const SessionSchema = obj({room:RoomSchema,member:MemberSchema,shareToken:id.optional()});
export const VoteSchema = obj({memberId:id,candidateId:id,jobId:id,rank:int.min(1).max(5),comment:text.optional(),revision:count.optional()});
export const VoteSummarySchema = obj({candidateId:id,rank1Count:int,eligibleMembers:int});
export const VoteResponseSchema = obj({voteId:id,accepted:b,voteSummary:VoteSummarySchema});
export const VenueSchema=obj({name:text,poiId:id,coord:CoordSchema,category:text,city:text,address:str.optional(),adcode:str.optional(),typecode:str.optional(),cost:n.optional(),rating:n.optional(),businessArea:str.optional()});
export type Venue=z.infer<typeof VenueSchema>;
export const VenueSearchSchema=obj({city:text,keywords:z.string().trim().min(2).max(80)});
const detour=count.max(240).nullable();
export const AgreementSchema=obj({jobId:id,revision:count,group:count.max(2880).nullable(),limits:z.record(id,count.max(240)),editable:id.array(),allowedCandidateIds:id.array().optional()});
export type Agreement=z.infer<typeof AgreementSchema>;
export const AgreementEditSchema=obj({jobId:id,revision:count,group:count.max(2880).nullable().optional(),
  changes:obj({memberId:id,minutes:detour}).array().max(12)}).refine(v=>v.group!==undefined||v.changes.length>0);
export const AgreementPreviewSchema=obj({allowedCandidateIds:id.array()});
export const DecisionConsentRequestSchema=obj({jobId:id,candidateId:id,revision:count,choice:z.enum(["accept","decline","withdraw"])});
export const DecisionProposalSchema=DecisionConsentRequestSchema.omit({choice:true});
const DecisionConsentSummarySchema=obj({candidateId:id,required:count,accepted:count,declined:count,ownRequired:b,ownChoice:z.enum(["accept","decline"]).nullable()});
export const DecisionRequestSchema=obj({jobId:id,candidateId:id,version:count,meetAt:dt,revision:count.optional()});
export const DecisionSchema=DecisionRequestSchema.extend({confirmedAt:dt});
export const DecisionActionSchema=obj({jobId:id,candidateId:id,confirmedAt:dt});
export const FeedbackSchema=DecisionActionSchema.extend({outcome:z.enum(["chosen","original","alternative","other","cancelled"]),reason:z.enum(["travel","walk","location","price","atmosphere","other"]).optional()});
export const RoomSnapshotSchema = obj({room:RoomSchema,members:MemberSchema.array(),managedSeats:id.array().optional(),pendingSeats:z.record(id,dt).optional(),proposalId:id.optional(),votes:VoteSummarySchema.array(),lastSeq:int,currentJobId:id.nullable(),selfMemberId:id,decision:DecisionSchema.nullish(),feedback:FeedbackSchema.nullish(),needsRecompute:b.optional(),original:VenueSchema.optional(),agreement:AgreementSchema.optional(),decisionConsents:DecisionConsentSummarySchema.array().optional()});
export const MemberResponseSchema = obj({member:MemberSchema,version:int});
export const RemoveMemberResponseSchema = obj({memberId:id,version:int});
export const ComputeOptionsSchema = obj({candidateLimit:int.min(1).max(5).default(3),includeIsochrones:b.default(true),includeDeeplinks:b.default(true)});
export const SubmitSchema = obj({dateTime:dt,durationMinutes:int.min(30).max(720).default(180),weatherPolicy:z.enum(["adaptive","ignore"]).default("adaptive"),options:ComputeOptionsSchema.prefault({}),originalPoiId:id.optional(),additionalPoiIds:id.array().max(2).optional(),fullComparison:b.optional()})
  .refine(v=>!v.additionalPoiIds||new Set(v.additionalPoiIds).size===v.additionalPoiIds.length,"新增候选不能重复");
export const JobSchema = obj({jobId:id,requestId:id,status:z.literal("queued"),eventsUrl:str});
const fresh = z.enum(["fresh","stale","unavailable","ignored"]);
export const StampSchema = obj({provider:z.enum(["amap-lbs","amap-mcp","qianyu"]),observedAt:dt,status:fresh});
export const LegSchema = obj({memberId:id,rawMinutes:n,burdenMinutes:n,normalizedBurden:n,route:obj({distanceMeters:n,transfers:int.nullable(),walkingMeters:n.nullable(),walkingMinutes:n.nullish(),candidateSideWalkingMinutes:n.nullish(),planIndex:int.nonnegative().optional(),planCount:int.positive().optional(),mode:TravelModeSchema,polyline:XYSchema.array().nullable(),timeBasis:z.enum(["requested","queryTime"])}),navigationDeeplink:str.nullable()});
export const ScoreSchema = obj({total:n,tMax:n,tMean:n,variance:n,range:n,weatherPenalty:n.nullable(),vibrancy:n.nullable(),preferenceMatch:n.nullable(),livingCircle15:n.nullable()});
export const WeightsSchema = obj({tMax:n,variance:n,range:n,tMean:n,weather:n,vibrancy:n,preference:n,livingCircle15:n});
const individual = obj({memberId:id,area:AreaSchema.nullable()});
export const CoverageSchema = obj({geometryCrs:z.literal("GCJ-02"),resolutionMeters:z.literal(500),approximation:z.literal("sampled-cell-union"),sampleCount:int,intersection:AreaSchema.nullable(),individual:individual.array()});
export const StopSchema = obj({order:int,name:text,category:text,coord:CoordSchema,poiId:id.optional(),walkFromPreviousMinutes:n,stayMinutes:n});
export const ExplanationSchema = obj({deterministic:b,summary:str.min(1),evidence:str.array(),evidenceDeterministic:b.optional(),summarySource:z.enum(["rules","llm"]).optional()});
export const HubSchema = obj({candidateId:id,rank:int,feasible:b,selectionSource:z.enum(["search","assistant"]).optional(),center:obj({name:text,coord:CoordSchema,gridKey:id,poiId:id.optional(),category:text.optional(),address:str.optional(),adcode:str.optional(),rating:z.number().positive().max(5).optional(),cost:z.number().positive().max(5000).optional(),businessArea:z.string().trim().min(1).optional(),typecode:z.string().regex(/^\d{6}$/).optional()}),score:ScoreSchema,members:LegSchema.array(),isochrones:CoverageSchema.nullable(),microItinerary:StopSchema.array(),deeplinks:obj({personalMapUrl:str.nullable(),taxiUrls:str.array()}),explanation:ExplanationSchema,sources:StampSchema.array(),maxRawMinutes:n,rawRangeMinutes:n});
export const CandidateRequestSchema = obj({candidateId:id});
export const AssistantRequestSchema=obj({prompt:z.string().trim().min(1).max(500),candidateId:id.optional()});
export const AssistantResultSchema=obj({jobId:id,candidateId:id,summary:str,source:z.enum(["llm+mcp","rules+mcp","llm+rest","rules+rest"]),items:obj({name:text,poiId:id,coord:CoordSchema,rating:n.nullable(),cost:n.nullable(),matchReason:str,memberMinutes:obj({memberId:id,minutes:n}).array(),farthestMinutes:n,farthestMemberIds:id.array(),spreadMinutes:n}).array(),trace:obj({tool:str,paramsSummary:str,durationMs:int,resultCount:int,status:z.enum(["success","degraded"]),cached:b.optional()}).array()});
export type AssistantResult=z.infer<typeof AssistantResultSchema>;
const intersectionScope=obj({targetMemberIds:id.array(),coveredMemberIds:id.array(),complete:b,state:z.enum(["unknown","subset","empty","overlap","redacted"]),direction:z.literal("fromAnchor")});
export const OfficialIsochronesSchema = obj({provider:z.literal("qianyu"),geometryCrs:z.literal("GCJ-02"),individual:individual.extend({minutes:int,travelMode:TravelModeSchema}).array(),intersection:AreaSchema.nullable(),scope:intersectionScope.optional(),pendingMemberIds:id.array().optional(),failedMemberIds:id.array().optional(),observedAt:dt});
export const ProfileSchema = obj({candidateId:id,provider:z.literal("qianyu"),radius:z.literal(500),startTime:str,endTime:str,profile:z.record(str,z.json()),observedAt:dt});
const mapLine = obj({title:str,pointInfoList:obj({name:str,poiId:id,lon:n,lat:n}).array()});
export const PersonalMapSchema = obj({candidateId:id,schemaUrl:str,qrCodeUrl:str.nullable(),lineList:mapLine.array(),navigationUrl:str,taxiUrl:str,observedAt:dt});
const BaselineMemberSchema = obj({memberId:id,rawMinutes:n.nullable(),status:z.enum(["ok","noRoute","unknown"])});
const BaselineCandidateSchema = obj({candidateId:id,name:text,coord:CoordSchema.optional(),observedAt:dt.optional(),maxRawMinutes:n,rawRangeMinutes:n,totalMinutes:n});
export const BaselineComparisonSchema = obj({
  permissionVersion:int.optional(),minTotalScope:z.enum(["allFeasible","displayed"]).optional(),timeComparable:b.optional(),
  midpoint:obj({
    coord:CoordSchema.nullable(),
    offsetMetersToTop1:n.nullable(),
    members:BaselineMemberSchema.array(),
    maxRawMinutes:n.nullable(),
    rawRangeMinutes:n.nullable(),
    totalMinutes:n.nullable(),
    observedAt:dt,
  }),
  minTotal:BaselineCandidateSchema.nullable(),
  chosen:BaselineCandidateSchema,
});
const winner=obj({candidateId:id,name:text,maxRawMinutes:n,totalMinutes:n,careMembers:obj({memberId:id,care:CareSchema,walkingMinutes:n.nullable(),candidateSideWalkingMinutes:n.nullish(),transfers:int.nullable(),rawMinutes:n,planIndex:int.nonnegative().optional(),planCount:int.positive().optional()}).array()});
const careComparison=obj({withCare:winner.nullable(),withoutCare:winner.nullable(),changedWinner:b.nullable(),otherMembersDeltaMinutes:n.nullable()});
export const DiagnosticSchema = obj({memberId:id,reason:z.enum(["noRoute","overLimit","unknown","excluded","careLimit"]),overByMinutes:n.nullable(),candidateId:id.optional(),detail:str.optional(),requiredMinutes:minutes.optional()});
const searchAudit=obj({purpose:text,count:int,physical:int});
export const OriginalCheckSchema=obj({place:VenueSchema,candidateId:id,eligible:b,members:BaselineMemberSchema.extend({overLimit:b.nullable(),walking:n.nullable(),transfers:int.nullable(),reason:DiagnosticSchema.shape.reason.nullable()}).array()});
const audit=obj({dateTime:dt,searches:searchAudit.array(),lbsCalls:int,checked:int,feasible:int,
  original:OriginalCheckSchema.optional(),fullComparison:b.optional(),durationMinutes:int.optional(),weatherPolicy:SubmitSchema.shape.weatherPolicy.optional(),
  funnel:obj({seeds:count,seedChecks:count,placesFound:count,publicPool:count,attempted:count,checked:count,feasible:count,pareto:count,displayed:count}).optional(),
  checkedCandidates:obj({candidateId:id,name:text,coord:CoordSchema,status:z.enum(["displayed","pareto","dominated","infeasible"]),
    careStatus:z.enum(["displayed","pareto","dominated","infeasible"]).optional(),plainStatus:z.enum(["displayed","pareto","dominated","infeasible"]).optional(),
    maxRawMinutes:n.nullable(),totalMinutes:n.nullable(),rawRangeMinutes:n.nullable(),reason:z.enum(["overLimit","careLimit","noRoute","unknown","excluded"]).optional()}).array().optional(),
  interfaces:z.record(str,obj({sent:count,cacheHits:count})).optional(),stageMs:z.record(str,count).optional(),
  totalMs:count.optional(),physicalCalls:count.optional(),cacheHits:count.optional(),
  qianyu:obj({profileHits:count,isochroneHits:count,personalMapHits:count,creditsConsumed:count}).optional(),
  dominatedCount:count.optional().describe("Feasible candidates removed by dominance before geographic deduplication and the result limit. Absent on older jobs."),
  distancesMeters:int.array(),basicSearchLimit:int,lbsLimit:int,minTotal:BaselineCandidateSchema.nullable().optional()});
export const ResultSchema = obj({jobId:id,careComparison:careComparison.nullish(),permissionVersion:int.optional(),mode:ModeSchema,status:z.enum(["completed","noFeasible","insufficientData"]),scoreConfidence:z.enum(["full","reduced"]),confidenceNote:str.optional(),summary:str.optional(),suggestions:str.array().optional(),audit:audit.optional(),dataStatus:obj({poiEnrichment:fresh,weather:fresh,qianyu:fresh}),weights:WeightsSchema,candidates:HubSchema.array(),diagnostics:DiagnosticSchema.array(),coverage:CoverageSchema.nullable(),qianyuIsochrones:OfficialIsochronesSchema.nullable(),qianyuProfiles:ProfileSchema.array(),personalMaps:PersonalMapSchema.array()});
export const ErrorSchema = obj({error:obj({code:str,message:str,retryable:b,requestId:id})});
export const JobStateSchema = z.union([obj({status:z.enum(["queued","running"])}),ResultSchema,obj({status:z.literal("failed"),error:ErrorSchema})]);
export const ResolveSchema = obj({address:z.string().trim().min(1).max(256),city:text.optional()});
export const ResolvedSchema = obj({coord:CoordSchema,formattedAddress:str,city:str,district:str,adcode:str,gridKey:id,precision:z.enum(["provider","grid"])});
export const MapConfigSchema = obj({jsKey:str,securityProxyPath:z.literal("/_AMapService"),amapConfigured:b,qianyuConfigured:b,llmConfigured:b.optional()});
const state = z.enum(["ok","degraded","unconfigured"]);
export const HealthSchema = obj({status:z.enum(["ok","degraded"]),version:str,db:z.enum(["ok","error"]),adapters:obj({amapLbs:state,amapMcp:state,qianyu:state}),serverTime:dt});
const meter = obj({monthUsed:int,monthLimit:int,qps:n});
export const QuotaSchema = obj({providers:obj({lbs:meter,basicSearch:meter,weather:meter,inputtips:obj({monthUsed:count,monthLimit:count,dayUsed:count,dayLimit:count}).optional(),qianyu:obj({consumed:int,reserved:int,limit:int,remaining:int,contestBudget:int,dailyConsumed:count.optional(),dailyLimit:int.nullable().optional(),dailyRemaining:int.nullable().optional()})}),cache:obj({hitRate24h:n.nullable(),staleResponses24h:int}),alerts:str.array()});
export const PresetSchema = obj({presetId:id,title:text,description:text,city:text,cityAdcode:id,mode:ModeSchema,anchorCount:int,anchors:AnchorSchema.extend({travelMode:TravelModeSchema,care:CareSchema.nullish()}).array()});
export const PresetsSchema = obj({items:PresetSchema.array()});
export const LaunchSchema = obj({displayName:text.optional()});
export const CardSchema = obj({cardId:id,title:text,description:str,mode:ModeSchema,city:str,cityAdcode:str,anchorCount:int,fairnessSummary:obj({maxNormalizedBurden:n,range:n}).nullable(),tags:text.array(),createdAt:dt,cloneCount:int,showcase:b,publicHub:obj({name:text,coord:CoordSchema}).nullable()});
export const PlazaQuerySchema = obj({cityAdcode:id.optional(),mode:ModeSchema.optional(),category:text.optional(),sort:z.enum(["recent","fairness","popular"]).default("recent"),cursor:id.optional(),limit:z.coerce.number().int().min(1).max(50).default(20)});
export const PlazaPageSchema = obj({items:CardSchema.array(),nextCursor:id.nullable()});
export const PublishSchema = obj({jobId:id,candidateId:id.optional(),title:text,description:text.optional(),tags:text.array().max(20),visibility:z.literal("public")});
export const PublishedSchema = obj({card:CardSchema});
export const CloneSchema = obj({displayName:text,replaceAnchors:AnchorSchema.extend({travelMode:TravelModeSchema,care:CareSchema.optional()}).array().max(12).default([]),dateTime:dt.optional()});
export const ClonedSchema = obj({room:SessionSchema,job:JobSchema.optional()});
export const StageSchema = obj({stage:str,message:str,percent:int.min(0).max(100),completed:int,total:int});
export const EmptySchema = obj({});
const envelope = {requestId:id,seq:int.positive(),serverTime:dt};
export const EventSchema = z.discriminatedUnion("event",[
  obj({...envelope,event:z.enum(["room.member_joined","room.member_updated","room.member_revealed","room.member_removed"]),payload:obj({memberId:id,changedFields:str.array(),version:int})}),
  obj({...envelope,event:z.literal("room.vote_changed"),payload:VoteSummarySchema}),
  obj({...envelope,event:z.literal("room.decision_changed"),payload:obj({jobId:id})}),
  obj({...envelope,event:z.enum(["room.agreement_changed","room.consent_changed","room.proposal_changed"]),payload:obj({jobId:id,candidateId:id.optional()})}),
  obj({...envelope,event:z.enum(["room.compute_started","room.compute_finished"]),payload:obj({jobId:id})}),
  obj({...envelope,event:z.literal("room.expiring"),payload:obj({expiresAt:dt})}),
  obj({...envelope,event:z.enum(["compute.accepted","compute.geocoding","compute.candidate_generation","compute.matrix_screening","compute.poi_enrichment","compute.weather_enrichment","compute.qianyu_enrichment","compute.ranking"]),payload:StageSchema}),
  obj({...envelope,event:z.literal("compute.warning"),payload:obj({code:str,message:str})}),
  obj({...envelope,event:z.literal("compute.final"),payload:ResultSchema}),
  obj({...envelope,event:z.literal("compute.failed"),payload:ErrorSchema}),
  obj({...envelope,event:z.literal("stream.reset"),payload:obj({snapshotUrl:str})})
]);

export type Mode=z.infer<typeof ModeSchema>;
export type TravelMode=z.infer<typeof TravelModeSchema>;
export type Coord=z.infer<typeof CoordSchema>;
export type XY=z.infer<typeof XYSchema>;
export type Area=z.infer<typeof AreaSchema>;
export type Anchor=z.infer<typeof AnchorSchema>;
export type Member=z.infer<typeof MemberSchema>;
export type MemberInput=z.infer<typeof AddMemberSchema>;
export type MemberPatch=z.infer<typeof MemberPatchSchema>;
export type Preferences=z.infer<typeof PreferencesSchema>;
export type Settings=z.infer<typeof SettingsSchema>;
export type Room=z.infer<typeof RoomSchema>;
export type Session=z.infer<typeof SessionSchema>;
export type RoomSnapshot=z.infer<typeof RoomSnapshotSchema>;
export type Submit=z.infer<typeof SubmitSchema>;
export type Job=z.infer<typeof JobSchema>;
export type JobState=z.infer<typeof JobStateSchema>;
export type Leg=z.infer<typeof LegSchema>;
export type Score=z.infer<typeof ScoreSchema>;
export type Weights=z.infer<typeof WeightsSchema>;
export type Coverage=z.infer<typeof CoverageSchema>;
export type Stop=z.infer<typeof StopSchema>;
export type Hub=z.infer<typeof HubSchema>;
export type SpatialComputeResult=z.infer<typeof ResultSchema>;
export type Result=SpatialComputeResult;
export type Card=z.infer<typeof CardSchema>;
export type Preset=z.infer<typeof PresetSchema>;
export type Health=z.infer<typeof HealthSchema>;
export type Quota=z.infer<typeof QuotaSchema>;
export type MapConfig=z.infer<typeof MapConfigSchema>;
export type OfficialIsochrones=z.infer<typeof OfficialIsochronesSchema>;
export type Profile=z.infer<typeof ProfileSchema>;
export type PersonalMap=z.infer<typeof PersonalMapSchema>;
export type BaselineComparison=z.infer<typeof BaselineComparisonSchema>;

export function savingVerdict(minutes: number): 'better' | 'worse' | 'tied' {
  return minutes > 0 ? 'better' : minutes < 0 ? 'worse' : 'tied';
}
export type SseEvent=z.infer<typeof EventSchema>;
export type ApiError=z.infer<typeof ErrorSchema>;
export type CreateRoomRequest=z.input<typeof CreateRoomSchema>;
export type JoinRoomRequest=z.input<typeof JoinRoomSchema>;
export type Vote=z.infer<typeof VoteSchema>;
export type VoteSummary=z.infer<typeof VoteSummarySchema>;
export type MemberResponse=z.infer<typeof MemberResponseSchema>;
export type SubmitRequest=z.input<typeof SubmitSchema>;
export type ResolveRequest=z.input<typeof ResolveSchema>;
export type Resolved=z.infer<typeof ResolvedSchema>;
export type PublishRequest=z.input<typeof PublishSchema>;
export type CloneRequest=z.input<typeof CloneSchema>;
export type Cloned=z.infer<typeof ClonedSchema>;
export type PlazaPage=z.infer<typeof PlazaPageSchema>;
export type PlazaQuery=z.input<typeof PlazaQuerySchema>;
