# HeDian frontend contracts

Import types and runtime validators from `@hedian/contracts`. `src/index.ts` is the complete public entry point. Requests use `/api/v1`. Use `credentials: "include"` for fetch and `{withCredentials: true}` for cross-origin EventSource.

| Operation | Request or query schema | Success schema |
| --- | --- | --- |
| Health, quota, map configuration | | `HealthSchema`, `QuotaSchema`, `MapConfigSchema` |
| Resolve an address | `ResolveSchema` | `ResolvedSchema` |
| List presets, launch one | `LaunchSchema` for launch | `PresetsSchema`, `SessionSchema` |
| Create or join room | `CreateRoomSchema`, `JoinRoomSchema` | `SessionSchema` |
| Read room | | `RoomSnapshotSchema` |
| Quick-add or edit member | `AddMemberSchema`, `MemberPatchSchema` | `MemberResponseSchema` |
| Delete member | | `RemoveMemberResponseSchema` |
| Vote | `VoteSchema` | `VoteResponseSchema` |
| Submit computation | `SubmitSchema` | `JobSchema` |
| Read job | | `JobStateSchema` |
| Subscribe to room or job | `Last-Event-ID` for replay | `EventSchema` |
| Official isochrones | `EmptySchema` | `OfficialIsochronesSchema` |
| Official crowd profile | `CandidateRequestSchema` | `ProfileSchema` |
| Export personal map | `CandidateRequestSchema` | `PersonalMapSchema` |
| Browse, publish, clone plaza card | `PlazaQuerySchema`, `PublishSchema`, `CloneSchema` | `PlazaPageSchema`, `PublishedSchema`, `ClonedSchema` |

`Session.shareToken` is the invitation credential. A preset launch returns the owner session. Submit a computation with the session's `room.roomId` and a timezone-qualified `dateTime`. The `202` response includes `eventsUrl`. Listen for named events including `compute.final` and `compute.failed`, then call `EventSource.close()` on terminal events. Fetch the job again after an enrichment to refresh its attachments.

`ResultSchema` validates a completed computation, including `noFeasible` and `insufficientData`. Raw route times are minutes, distances are metres, coordinates use GCJ-02 `[lon, lat]`, and a lower `score.total` ranks higher. Missing geometry or weights are explicit. Privacy projections can remove another member's polyline and navigation link. Showcase cards have `showcase: true` and a nullable `fairnessSummary` until a real job supplies a score.

`Resolved.precision` identifies a fresh provider match or a privacy-grid cache hit. `Profile.profile` retains provider-defined dimensions. `PersonalMap.schemaUrl` is the Amap app link and `qrCodeUrl` is nullable. The map marker link opens the public destination for pickup or drop-off confirmation.
