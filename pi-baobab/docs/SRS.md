# Software Requirements Specification
## Interactive Reasoning Control and Scoped Model Adaptation Platform

| Document property | Value |
|---|---|
| Document type | Software Requirements Specification (SRS) |
| Version | 0.4.1 |
| Status | Approved baseline with benchmark amendment |
| Approval | Approved |
| Implementation progress | See [overall implementation status](#211-overall-implementation-status) in section 21.1. |
| Implementation environment | Local Windows system with Codex |
| Architecture | Pi, Baobab, TypeScript, Python |
| Writing standard | ASD-STE100 Simplified Technical English |
| Primary verification method | Functional requirement testing |

# 1. Introduction

## 1.1 Purpose

This document specifies the requirements for an interactive reasoning control and model adaptation platform.

The platform shall let users examine, select, modify, and evaluate reasoning that a language model generates.

The platform shall collect user feedback and verified results as training data. The platform shall use this data to improve subsequent model behavior.

The platform shall support independent training scopes. A training scope shall control the data, training operations, and model adapters available to an authorized user.

The platform shall also let an independently running teacher agent control the reasoning of a student model. The platform shall support autonomous fine-tuning of the student model with authorized teacher feedback.

## 1.2 Objectives

The platform has these objectives:

- Give users control of model reasoning before the model completes a response.
- Generate alternative reasoning paths from a common context.
- Let users correct incorrect or inefficient reasoning.
- Preserve reasoning paths and their associated evidence.
- Convert approved human and teacher feedback into training data.
- Let a separate teacher agent guide a student model without continuous human input.
- Support local model adaptation with limited hardware resources.
- Support independent model adapters for different training scopes.
- Preserve the original model weights.
- Prevent unauthorized access to training data.
- Prevent unapproved tool execution.
- Verify software behavior through functional tests.
- Minimize unnecessary software complexity.

## 1.3 System boundary

The platform includes these components:

| Component | Responsibility |
|---|---|
| Baobab interface | Graphical reasoning control and training management |
| Pi extension | Integration with the Pi agent runtime |
| Reasoning controller | Generation, selection, modification, and continuation of reasoning paths |
| Inference adapter | Communication with an inference engine |
| Feedback recorder | Collection of human decisions, teacher decisions, and execution results |
| Teacher agent interface | Authorized control of student reasoning by an independent agent |
| Scope manager | Management of training scope and access permissions |
| Dataset manager | Preparation and validation of training data |
| Training engine | Model adaptation and reward model training |
| Evaluation engine | Measurement of model capability and inference performance with gBench and independent evaluation data |
| Adapter manager | Storage, selection, deployment, and removal of model adapters |

The platform shall reuse existing Pi and Baobab functions where those functions satisfy the requirements.

The platform shall not implement a replacement inference engine unless an existing inference engine cannot satisfy a required function.

## 1.4 Requirements terminology

The word **shall** identifies a mandatory requirement.

The word **should** identifies a preferred requirement.

The word **may** identifies a permitted function.

Each requirement has a unique identifier. Requirement identifiers shall identify requirements only.

Requirement identifiers shall not determine software names, file names, class names, function names, or other implementation names.

## 1.5 Definitions

| Term | Definition |
|---|---|
| Language model | A model that generates text or other structured output from input tokens |
| Inference | The operation that uses a model to generate output |
| Token | A unit of model input or output |
| Context | The information available to the model during inference |
| Reasoning trace | Reasoning text that the model makes available to the platform |
| Reasoning branch | An independent continuation from a specified context |
| Reasoning step | A recorded part of a reasoning trace |
| Checkpoint | A recorded position from which the platform can request continuation |
| Feedback | A human or automated decision about model behavior |
| Teacher agent | An independently running AI agent that examines and controls student reasoning |
| Student model | The language model that receives reasoning guidance and adaptation |
| Teaching session | A controlled operation in which a teacher agent guides a student model |
| Knowledge distillation | Training a student model with examples or signals from a teacher model |
| Base model | The original model before adaptation |
| Model weights | Numerical parameters that determine model behavior |
| Fine-tuning | Training that changes model behavior for a specified purpose |
| Low-Rank Adaptation (LoRA) | A method that trains additional parameters without changing the base model weights |
| Adapter | A set of trained parameters that changes base model behavior |
| Quantization | A method that represents model parameters with reduced numerical precision |
| Quantized Low-Rank Adaptation (QLoRA) | LoRA training that uses a quantized base model |
| Supervised Fine-Tuning (SFT) | Training that uses examples of preferred model output |
| Direct Preference Optimization (DPO) | Training that uses preferred and rejected output pairs |
| Process Reward Model (PRM) | A model that assigns scores to intermediate reasoning steps |
| Group Relative Policy Optimization (GRPO) | A reinforcement learning method that compares rewards across a group of generated outputs |
| Reward | A numerical value that represents an evaluation result |
| Training scope | A defined boundary for training data, permissions, and model adapters |
| Dataset | A collection of records for training or evaluation |
| Provenance | Information that identifies the source and history of a record |
| Key-value cache (KV cache) | Stored attention data that an inference engine can reuse |
| Application Programming Interface (API) | A defined interface for communication between software components |
| Graphical User Interface (GUI) | An interface that uses graphical controls |
| Terminal User Interface (TUI) | An interface that uses a terminal |
| Graphics Processing Unit (GPU) | A processor that supports parallel calculations |
| Video Random Access Memory (VRAM) | Memory available to a GPU |
| Continuous Integration (CI) | Automated software verification after source changes |
| Regression | A reduction in previously verified software or model behavior |
| Benchmark | A defined set of tasks or workloads with a specified measurement procedure |
| Baseline | A recorded result that supplies a reference for comparison |
| gBench | The Google DeepMind benchmark suite for model capability and serving performance |
| Serving performance | The rate and time at which an inference server processes requests |
| Smoke test | A small set of checks for basic operation failures |
| Held-out data | Evaluation data that does not enter training or teacher guidance |
| Percentage point | The arithmetic difference between two percentages |

Reasoning traces do not necessarily represent all internal model calculations.

# 2. Architecture Requirements

## 2.1 Application architecture

**ARC-001 — Pi integration**

The platform shall integrate with Pi through its supported extension interfaces.

**ARC-002 — Baobab integration**

The platform shall use Baobab as the primary graphical interface.

The platform shall preserve existing Baobab functions that satisfy this specification.

**ARC-003 — Application language**

The Pi extension and graphical application shall use TypeScript.

**ARC-004 — Training language**

The training engine shall use Python.

**ARC-005 — Native computation**

The platform shall use existing native libraries for computationally intensive GPU operations.

**ARC-006 — Separation of responsibilities**

The platform shall separate application control, inference, training, evaluation, and adapter management.

**ARC-007 — Inference independence**

The platform shall not require changes to the graphical interface to support an additional inference engine.

**ARC-008 — Training independence**

The platform shall not require changes to reasoning data when the training engine changes.

**ARC-009 — Local operation**

The platform shall support local operation without a remote service.

**ARC-010 — Optional remote services**

The platform may support remote inference and remote training.

The platform shall not transmit local data without authorization.

**ARC-011 — Existing functions**

The platform shall use existing Pi functions for agent execution, context management, and session management when applicable.

**ARC-012 — Communication**

The platform shall use a documented interface for communication between TypeScript and Python components.

The interface shall support structured requests, results, errors, and cancellation.

**ARC-013 — Source ownership**

Each persistent record type shall have one authoritative source.

The platform shall not maintain unnecessary independent copies of authoritative records.

**ARC-014 — Implementation simplicity**

The implementation shall use the minimum number of components necessary to satisfy the requirements.

New dependencies shall have a documented technical purpose.

**ARC-015 — Dependency licenses**

The project shall identify the applicable licenses of reused software.

The project shall resolve redistribution restrictions before publication.

## 2.2 Local development environment

The owner uses the locally installed Codex coding agent to implement this specification. Codex is a development tool. It is not a required runtime dependency or the required teacher agent.

The owner supplies the following installed tools and local resources. The project shall verify their availability and versions on the local system before it uses them.

| Tool or resource | Owner-specified configuration |
|---|---|
| Codex | Installed locally. Use for implementation and verification. |
| Pi agent | Installed through Bun, a JavaScript runtime and package manager. |
| Unsloth | Installed locally with downloaded models. Use for initial model training. |
| llama.cpp | Installed at `D:\llama.cpp\llama`. Use for initial student inference and adapter deployment. |
| Local model storage | `F:\Users\Akash\Documents\huggingface\hub` |
| Reference model | Gemma 2B, a Gemma model with approximately two billion parameters. Use for local implementation and routine model-dependent functional tests. |
| gBench | Existing local source checkout at `D:\projects\gbench`. Use for model capability and serving performance benchmarks. |

**ARC-016 — Installed tool reuse**

The project shall use the installed Pi agent, Unsloth, and llama.cpp for initial implementation and local verification.

The project shall not reinstall, upgrade, or replace these tools without a documented technical necessity and owner authorization.

**ARC-017 — Local environment verification**

Before implementation depends on an installed tool, the project shall identify its version, executable location or Python environment, and supported interfaces.

The project shall check that the Pi agent installed through Bun can load the extension.

The project shall identify the llama.cpp executables in the specified installation and verify the Unsloth training environment.

The project shall record missing functions or incompatible versions as open conditions.

**ARC-018 — Configurable local paths**

The platform shall support the owner-specified llama.cpp and model storage paths through configuration.

The platform shall not require these absolute paths on other systems.

The project shall document how to set or change the paths.

**ARC-019 — Local model reuse**

The project shall examine the existing local model storage before it requests a model download.

The project shall use compatible local model files where available.

The project shall request owner authorization before it downloads additional model weights or replaces existing model files.

**ARC-020 — Initial integration boundary**

The project shall implement and verify llama.cpp student inference and Unsloth training before it starts integration of other inference or training engines.

The project shall keep the existing interfaces independent of a specific engine.

The project shall not add speculative engine adapters, dependencies, or tests for deferred integrations.

The external teacher-agent interface remains in scope. It shall not require another student inference engine.

**ARC-021 — Local benchmark reuse**

The project shall use the existing gBench checkout at `D:\projects\gbench`.

The platform shall let the user configure this path.

The project shall verify the checkout revision, Python environment, dependencies, and applicable benchmark functions.

The project shall not clone another copy or update the checkout without owner authorization.

The project shall use gBench with the installed llama.cpp server. This operation shall not require integration of another inference engine.

The project shall not replace the installed Unsloth training environment to satisfy gBench dependencies.

# 3. Pi Integration Requirements

**PI-001 — Extension installation**

The platform shall support installation as a Pi extension.

**PI-002 — Normal operation**

The platform shall preserve normal Pi operation when interactive reasoning control is disabled.

**PI-003 — Session synchronization**

The platform shall synchronize relevant Pi session events with the graphical interface.

**PI-004 — Context preservation**

The platform shall preserve the applicable Pi context when it generates reasoning branches.

**PI-005 — Session association**

Each reasoning branch shall identify its associated Pi session.

**PI-006 — Branch selection**

The platform shall synchronize an approved reasoning continuation with the applicable Pi session.

**PI-007 — Existing tools**

The platform shall support tools that Pi makes available to the active session.

**PI-008 — Tool permissions**

The platform shall preserve the existing permissions of the Pi session.

The platform shall not increase tool permissions without authorization.

**PI-009 — Extension controls**

The platform shall let the user perform these operations from Pi:

- Enable interactive reasoning.
- Disable interactive reasoning.
- Open the graphical interface.
- Configure branch generation.
- Stop branch generation.
- Select the active training scope.
- Examine the active adapter.

**PI-010 — Session recovery**

The platform shall restore its association with persistent Pi sessions after a restart.

**PI-011 — Interface independence**

The platform shall preserve Pi operation when the graphical interface disconnects.

The platform shall apply the configured policy when user approval is necessary.

The default policy shall prevent unapproved continuation.

# 4. Interactive Reasoning Requirements

## 4.1 Reasoning generation

**RSN-001 — Candidate generation**

The platform shall generate a configurable number of reasoning branches from a common context.

**RSN-002 — Generation limits**

The platform shall let the user configure these limits:

- Number of reasoning branches.
- Tokens per branch.
- Maximum generation time.
- Maximum total generated tokens.
- Maximum concurrent branches.
- Maximum reasoning depth.

**RSN-003 — Generation parameters**

The platform shall support configuration of generation parameters that the inference engine makes available.

These parameters may include temperature, random seed, and token probability limits.

**RSN-004 — Independent generation**

Each reasoning branch shall have an independent generation state.

A branch shall not modify the generation state of another branch.

**RSN-005 — Concurrent generation**

The platform shall support concurrent branch generation when the inference engine supports this function.

**RSN-006 — Sequential generation**

The platform shall support sequential branch generation when hardware or inference engine limits prevent concurrent generation.

**RSN-007 — Partial generation**

The platform shall support reasoning checkpoints before the model completes its response.

**RSN-008 — Generation status**

The platform shall display the state of each reasoning branch.

The platform shall distinguish these states:

| State | Meaning |
|---|---|
| Pending | Generation does not start |
| Active | The model generates output |
| Paused | Generation stops at a checkpoint |
| Complete | Generation reaches its specified end |
| Approved | A user or authorized policy authorizes the branch |
| Rejected | The user rejects the branch |
| Cancelled | The user or system cancels generation |
| Failed | An error prevents completion |

**RSN-009 — Incremental output**

The platform shall display reasoning text as the inference engine supplies the text.

**RSN-010 — Reasoning availability**

The platform shall identify when an inference engine does not expose reasoning text.

The platform shall not represent generated summaries as original reasoning traces.

## 4.2 Reasoning control

**RSN-011 — Branch selection**

The platform shall let the user select any available reasoning branch.

**RSN-012 — Branch rejection**

The platform shall let the user reject a reasoning branch.

**RSN-013 — Branch retention**

The platform shall let the user retain an unselected branch for subsequent examination.

**RSN-014 — Reasoning modification**

The platform shall let the user modify reasoning text when the inference interface permits modification.

**RSN-015 — Guidance insertion**

The platform shall let the user insert additional instructions at a specified reasoning checkpoint.

**RSN-016 — Reasoning truncation**

The platform shall let the user remove the continuation after a specified checkpoint.

The platform shall preserve the original reasoning trace for comparison.

**RSN-017 — Continuation**

The platform shall continue generation from an approved reasoning checkpoint.

The platform shall identify the continuation method.

**RSN-018 — Continuation methods**

The platform shall distinguish these continuation methods:

- Restoration of inference state.
- Generation from a supplied reasoning prefix.
- Generation from user guidance in the conversation context.

The platform shall not identify these methods as equivalent.

**RSN-019 — Recursive branching**

The platform shall let the user generate additional branches from an existing reasoning checkpoint.

**RSN-020 — Branch comparison**

The platform shall let the user compare reasoning branches from a common context.

**RSN-021 — Branch synthesis**

The platform shall support generation of a new branch from selected information in multiple branches.

The platform shall preserve the source branch identifiers.

**RSN-022 — Original data preservation**

The platform shall preserve the original model output separately from user modifications.

**RSN-023 — Reasoning completion**

The platform shall let the user authorize the model to complete its response.

**RSN-024 — Control modes**

The platform shall support these control modes:

| Mode | Behavior |
|---|---|
| Disabled | Normal Pi operation |
| Manual | The user selects and approves reasoning branches |
| Assisted | The platform recommends branches. The user approves a branch. |
| Automatic | The platform selects branches under an authorized policy |
| Teacher-guided | A separate teacher agent controls reasoning under an authorized policy |

**RSN-025 — Manual interruption**

The platform shall let the user interrupt automatic reasoning control.

**RSN-026 — Cancellation**

The platform shall let the user cancel an active reasoning operation.

The platform shall release resources that the cancelled operation no longer uses.

## 4.3 Independent teacher-agent control

**TCH-001 — Independent agent**

The platform shall let a teacher agent run in a process or agent session separate from the student agent.

The platform shall not require the teacher agent to use Pi or the student inference engine.

**TCH-002 — Model selection**

The platform shall let the user select different models for the teacher and student.

The platform shall support a larger or more capable teacher model and a smaller local student model.

The platform shall not assume that a larger model produces correct results.

**TCH-003 — Connection**

The platform shall provide a documented, machine-readable API for teacher agents.

The API shall support local connections. It shall support remote connections when the user authorizes them.

The platform shall let an external agent connect to an existing student session or start an authorized teaching session.

**TCH-004 — Shared control functions**

The teacher interface shall use the same reasoning controller and permission checks as the human interfaces.

The platform shall not require a graphical interface or human input for each authorized teacher operation.

**TCH-005 — Student observations**

The platform shall let the teacher examine the authorized task context, reasoning branches, checkpoints, generation status, and tool results.

The platform shall identify reasoning text that is not available.

The teacher shall not receive protected data outside its authorized scope.

**TCH-006 — Teacher operations**

The platform shall let an authorized teacher request these operations:

- Generate one or more reasoning branches.
- Pause or cancel generation.
- Examine and compare branches.
- Select, retain, or reject a branch.
- Label reasoning steps.
- Modify a reasoning prefix when the inference interface permits modification.
- Insert guidance at a specified checkpoint.
- Return to a checkpoint and generate alternatives.
- Continue or complete student reasoning.
- Submit preferences, corrections, and outcome evaluations.

The platform shall apply RSN-018 and INF-004 to teacher operations.

**TCH-007 — Interactive operation**

The platform shall make student reasoning checkpoints available to the teacher before the student completes its response.

The platform shall let the teacher intervene at multiple checkpoints in the same response.

The platform shall not require generation of a complete response before each intervention.

**TCH-008 — Teacher decisions**

The teacher shall supply structured decisions that identify the target session, branch, checkpoint, requested operation, and reason for the decision.

The platform shall reject invalid, stale, or unauthorized decisions.

**TCH-009 — Control ownership**

The platform shall permit only one active controller to change a student session at a time.

An authorized user shall be able to take control from the teacher at any time.

The platform shall reject teacher commands from an earlier control period after the user takes control.

**TCH-010 — Authorization policy**

The platform shall require an authorized policy before a teacher starts an autonomous teaching session.

The policy shall specify the permitted scopes, models, tasks, reasoning operations, tools, and training operations.

The policy shall specify which decisions require human approval.

The teacher shall not be able to change this policy.

**TCH-011 — Teaching limits**

The platform shall enforce configurable limits for each teaching session.

These limits shall include task count, branch count, reasoning depth, total tokens, duration, retries, training iterations, and cost when applicable.

The platform shall stop or pause the session when it reaches a limit.

**TCH-012 — Teaching objectives**

The platform shall let an authorized user specify tasks, learning objectives, and acceptance criteria for the student.

The teacher may propose additional tasks within these limits.

The platform shall distinguish generated tasks from tasks that the user supplies.

**TCH-013 — Correction and continuation**

The platform shall let the teacher identify the first incorrect or unsupported reasoning step and supply a correction.

The platform shall preserve the original student output.

The platform shall record subsequent student output separately from the teacher correction.

**TCH-014 — Evidence**

The platform shall let the teacher examine actual execution evidence and request authorized verification operations.

The platform shall not represent a teacher judgment as proof of correctness.

The platform shall mark uncertain or contradictory evaluations for review or exclusion.

**TCH-015 — Tool restrictions**

Teacher approval shall authorize a state-changing tool operation only when the applicable policy permits that operation.

The platform shall enforce TOOL-001 through TOOL-009 for teacher-guided sessions.

The teacher shall not bypass the student tool permissions.

**TCH-016 — Connection failure**

The platform shall pause teacher-controlled continuation when the teacher disconnects or fails to respond within the specified time.

The platform shall preserve available student output and feedback.

The platform shall not silently authorize a pending operation.

**TCH-017 — Recovery**

The platform shall let an authorized user reconnect a teacher or resume a compatible teaching session.

The platform shall recheck permissions, remaining limits, and checkpoint identity before continuation.

Repeated commands shall not cause duplicate tool execution or duplicate training operations.

**TCH-018 — Operation without a teacher**

The platform shall preserve manual, assisted, and automatic reasoning modes when no teacher connects.

**TCH-019 — Teacher identity**

The platform shall record the teacher agent identity, model identity, applicable configuration, and policy version for each teaching session.

The platform shall preserve the association with the student model, adapter version, scope, and task.

**TCH-020 — Human supervision**

The platform shall let authorized users examine, pause, cancel, and resume a teaching session.

The platform shall let users reject or correct teacher feedback before it enters a dataset.

**TCH-021 — Data transmission**

The platform shall check scope permissions before it sends data to a teacher.

The platform shall apply the configured data minimization and remote transmission policies.

The platform shall not send student credentials or unrestricted workspace contents to the teacher.

**TCH-022 — Interface independence**

The platform shall verify the teacher API with a separately running agent.

The platform shall permit other agent harnesses to use the documented interface without changes to the student reasoning controller.

# 5. Inference Requirements

## 5.1 Inference engine integration

**INF-001 — Initial inference engine**

The platform shall use the locally installed llama.cpp as the initial student inference engine.

The project shall verify the applicable functions with the installation in section 2.2.

**INF-002 — Additional inference engines**

The architecture shall permit support for additional inference engines.

Integration of the following student inference engines is deferred until the project satisfies the initial integration acceptance conditions in section 23.7:

- NInfer.
- TensorFold.
- vLLM.
- Generic OpenAI-compatible inference interfaces.
- Other local or remote inference engines.

This deferral does not prevent the project from using the API of the installed llama.cpp server. It does not defer the independent teacher-agent interface.

**INF-003 — Capability identification**

The platform shall identify the functions available through each inference interface.

The platform shall distinguish these capabilities:

| Capability | Description |
|---|---|
| Reasoning access | Access to model reasoning text |
| Partial generation | Generation that stops before response completion |
| Prefix continuation | Generation from supplied partial output |
| State restoration | Restoration of a recorded inference state |
| Parallel generation | Concurrent generation of independent branches |
| Cache sharing | Reuse of applicable inference data across branches |
| Adapter loading | Application of trained model adapters |
| Cancellation | Termination of an inference operation |

**INF-004 — Unsupported operations**

The platform shall prevent operations that the active inference interface does not support.

The platform shall display the applicable limitation.

**INF-005 — Compatibility records**

The platform shall maintain a compatibility record for each supported inference engine and version.

## 5.2 Context and inference state

**INF-006 — Context reuse**

The platform shall reuse previously calculated inference data when the inference engine permits reuse.

**INF-007 — Cache sharing**

The platform shall share common context data between branches when the inference engine supports cache sharing.

**INF-008 — Checkpoint restoration**

The platform shall support restoration of recorded inference state when the inference engine exposes this function.

**INF-009 — State invalidation**

The platform shall invalidate inference state after the first changed token.

The platform shall preserve valid inference state before that token when the inference engine permits preservation.

**INF-010 — State compatibility**

The platform shall check model, tokenizer, adapter, and inference configuration compatibility before state restoration.

**INF-011 — State reconstruction**

The platform shall reconstruct context when it cannot restore the necessary inference state.

The platform shall identify when reconstruction occurs.

**INF-012 — Resource limits**

The platform shall prevent new inference operations when available resources are insufficient.

**INF-013 — Context capacity**

The platform shall permit configuration of context capacity up to the limits of the model and inference engine.

**INF-014 — Long-context target**

The platform shall support configuration of 131,072-token and 262,144-token contexts on compatible inference engines.

The platform shall not claim verified support until functional tests establish support.

**INF-015 — Hardware configuration**

The platform shall permit selection of inference devices that the inference engine makes available.

**INF-016 — Model identity**

Each reasoning operation shall identify the model and adapter versions that produce its output.

**INF-017 — State isolation**

The platform shall prevent unauthorized reuse of inference state between training scopes.

The platform shall invalidate incompatible state after an adapter change.

# 6. Tool Execution Requirements

**TOOL-001 — Default restrictions**

The platform shall prevent state-changing tool execution in unapproved reasoning branches.

**TOOL-002 — Read-only operations**

The platform may permit read-only tool execution in candidate branches under an authorized policy.

**TOOL-003 — Tool approval**

The platform shall let the user approve a branch before that branch performs state-changing operations.

An authorized teacher policy may approve specified operations without individual human approval. TCH-015 shall apply.

**TOOL-004 — Permission enforcement**

Tool approval shall not override Pi permissions or operating system restrictions.

**TOOL-005 — Tool records**

The platform shall record these data for each tool operation:

- Tool identity.
- Associated reasoning branch.
- Input.
- Result.
- Execution status.
- Applicable authorization.

Sensitive data shall follow the applicable retention policy.

**TOOL-006 — Branch isolation**

An unapproved branch shall not modify the persistent state of another branch.

**TOOL-007 — Execution evidence**

The platform shall associate applicable build results, test results, and execution records with the originating reasoning branch.

**TOOL-008 — Result accuracy**

The platform shall distinguish tool output from model-generated descriptions of tool output.

**TOOL-009 — External changes**

The platform shall not represent a reasoning rollback as a reversal of external changes.

The platform shall identify external changes that remain after branch rejection.

# 7. Training Scope Requirements

## 7.1 Scope definition

**SCP-001 — Independent scopes**

The platform shall support multiple independent training scopes.

**SCP-002 — Scope types**

The platform shall support these scope types:

| Scope type | Purpose |
|---|---|
| Global | General model behavior |
| Personal | Preferences and knowledge for one user |
| Organization | Behavior for an organization |
| Team | Shared behavior for a team |
| Workspace | Behavior for a collection of related resources |
| Project | Project-specific knowledge and procedures |
| Repository | Repository-specific behavior |
| Custom | A user-defined training boundary |

**SCP-003 — Scope identity**

Each training scope shall have a unique persistent identifier.

A change to a scope name shall not change its identifier.

**SCP-004 — Scope metadata**

Each training scope shall contain these data:

- Scope identifier.
- Scope type.
- Display name.
- Owner.
- Authorized members.
- Parent relationships, if applicable.
- Data access policy.
- Training policy.
- Adapter policy.
- Retention policy.

**SCP-005 — Scope relationships**

The platform shall support parent and child relationships between training scopes.

**SCP-006 — Independent relationships**

The platform shall support scopes that do not have a parent scope.

The platform shall not require all scope types to use a fixed hierarchy.

**SCP-007 — Relationship validation**

The platform shall prevent circular parent relationships.

**SCP-008 — Scope association**

The platform shall let authorized users associate workspaces, projects, repositories, and Pi sessions with training scopes.

## 7.2 Scope selection

**SCP-009 — Automatic scope identification**

The platform shall identify a training scope from an authorized resource association.

**SCP-010 — Manual scope selection**

The platform shall let an authorized user select a training scope manually.

**SCP-011 — Scope ambiguity**

The platform shall request scope selection when multiple incompatible scope associations apply.

**SCP-012 — Active scope display**

The platform shall display the active scope during reasoning, data collection, training, and inference.

**SCP-013 — Unassigned sessions**

The platform shall not add records from an unassigned session to a shared training scope.

**SCP-014 — Scope change**

The platform shall apply scope changes to subsequent operations.

The platform shall not change the recorded scope of existing data without authorization.

**SCP-015 — Operation scope**

Each training operation shall identify its target scope before execution.

The platform shall preserve this association for the complete operation.

## 7.3 Data isolation and access

**SCP-016 — Scope isolation**

The platform shall prevent unauthorized access to data from another training scope.

**SCP-017 — Independent permissions**

The platform shall support independent permissions for these operations:

- Examine scope data.
- Collect feedback.
- Modify dataset records.
- Approve training data.
- Start training.
- Evaluate adapters.
- Approve adapters.
- Deploy adapters.
- Export data or adapters.
- Manage scope membership.
- Delete scope data.

**SCP-018 — Access enforcement**

The platform shall enforce access permissions in the authoritative application component.

The platform shall not rely on graphical interface restrictions alone.

**SCP-019 — Default inheritance policy**

The platform shall disable cross-scope training data inheritance by default.

**SCP-020 — Authorized inheritance**

The platform shall let an authorized owner enable data inheritance from specified source scopes.

**SCP-021 — Inheritance direction**

The platform shall define the permitted direction of data inheritance.

A parent relationship shall not automatically authorize access in either direction.

**SCP-022 — Sibling isolation**

The platform shall prevent implicit data sharing between scopes that have the same parent.

**SCP-023 — Data transfer**

The platform shall let authorized users transfer approved training records between scopes.

The platform shall preserve source provenance.

**SCP-024 — Explicit promotion**

The platform shall require authorization before it promotes project-specific feedback to a shared or global scope.

**SCP-025 — Derived data restrictions**

The platform shall apply scope restrictions to generated datasets, adapters, reward models, and evaluation artifacts.

**SCP-026 — Scope removal**

The platform shall support removal of a training scope.

The platform shall identify dependent datasets, adapters, and active operations before removal.

**SCP-027 — Permission changes**

The platform shall enforce permission changes on subsequent access requests.

The platform shall identify derived artifacts that require additional review.

**SCP-028 — Training lineage**

The platform shall record all source scopes that contribute data to a training operation.

The platform shall preserve this lineage in the resulting adapter.

## 7.4 Scoped model adaptation

**SCP-029 — Scope-specific adapters**

The platform shall support independent LoRA adapters for each training scope.

**SCP-030 — Multiple adapters**

The platform shall support multiple adapter versions and purposes within one training scope.

**SCP-031 — Independent training**

The platform shall let authorized users train a scope-specific adapter without changing adapters in unrelated scopes.

**SCP-032 — Scope-specific preferences**

The platform shall support independent training objectives for different scopes.

Examples include:

| Scope | Example training objective |
|---|---|
| Personal | Preferred reasoning and response behavior |
| Team | Team engineering practices |
| Workspace | Shared workflows across multiple projects |
| Project | Project requirements and architecture |
| Repository | Repository conventions and implementation practices |
| Global | General reasoning quality |

**SCP-033 — Adapter inheritance**

The platform shall support authorized use of adapters from parent scopes.

The platform shall check permissions and adapter compatibility before use.

**SCP-034 — Adapter composition**

The platform may combine multiple compatible adapters when the inference engine supports adapter composition.

The platform shall not combine incompatible adapters.

**SCP-035 — Adapter precedence**

The platform shall use an explicit policy to resolve competing adapter selections.

The platform shall display the selected adapters and their applicable weights.

**SCP-036 — Conflict resolution**

The platform shall prevent ambiguous adapter activation.

The platform shall require a selection or a documented resolution policy.

**SCP-037 — Scope-specific evaluation**

The platform shall evaluate a scope-specific adapter against evaluation data applicable to that scope.

**SCP-038 — Scope-specific deployment**

The platform shall restrict adapter deployment to authorized scopes.

**SCP-039 — Scope-specific rollback**

The platform shall let authorized users restore an earlier adapter version for a specified scope.

**SCP-040 — No implicit global modification**

Training within a specific scope shall not modify the global adapter or base model.

**SCP-041 — Scope export**

The platform shall support authorized export of scope-specific datasets and adapters.

**SCP-042 — Derived artifact review**

Removal of training data shall not constitute removal of its influence from existing adapters.

The platform shall identify affected adapters for retirement or retraining.

# 8. Feedback and Training Data Requirements

## 8.1 Feedback collection

**FDB-001 — Feedback recording**

The platform shall record authorized human and teacher feedback about reasoning branches.

**FDB-002 — Preference feedback**

The platform shall support selection of preferred and rejected reasoning branches.

**FDB-003 — Correction feedback**

The platform shall support correction of individual reasoning steps and complete reasoning traces.

**FDB-004 — Step evaluation**

The platform shall let the user assign these labels to a reasoning step:

- Correct.
- Incorrect.
- Unsupported.
- Unnecessary.
- Incomplete.
- Not evaluated.

**FDB-005 — Outcome evaluation**

The platform shall record whether a reasoning branch produces the required result.

**FDB-006 — Feedback explanation**

The platform shall let the user supply an explanation for a feedback decision.

**FDB-007 — Feedback sources**

The platform shall distinguish these sources:

- Human evaluation.
- Automated evaluation.
- Tool execution results.
- Model-generated evaluation.
- Teacher-agent evaluation.
- External evaluation.

**FDB-008 — Feedback revision**

The platform shall let authorized users revise feedback.

The platform shall preserve the revision history.

**FDB-009 — Feedback consent**

The platform shall let users control whether their reasoning interactions become training data.

**FDB-010 — Evaluation independence**

The platform shall not represent human preference or teacher preference as proof of technical correctness.

**FDB-011 — Feedback attribution**

Each feedback record shall identify its source and applicable training scope.

## 8.2 Training records

**DAT-001 — Record contents**

Each training record shall contain applicable data from these categories:

| Category | Required information |
|---|---|
| Identity | Record identifier and creation time |
| Scope | Scope identifier and access policy |
| Model | Base model and adapter versions |
| Context | Prompt and applicable context |
| Reasoning | Original reasoning trace |
| Correction | Human or teacher modifications and guidance |
| Teacher | Teacher identity, model, policy, decision, and evidence references, when applicable |
| Branch | Parent branch and checkpoint identifiers |
| Preference | Preferred and rejected outputs |
| Outcome | Verified result and evidence references |
| Configuration | Applicable generation parameters |
| Provenance | Source, revision history, and authorization |

**DAT-002 — Original record preservation**

The platform shall preserve original reasoning records separately from derived training examples.

**DAT-003 — Context reconstruction**

The platform shall preserve sufficient authorized context to reconstruct a training example.

**DAT-004 — Data minimization**

The platform shall exclude information that the selected training objective does not require.

**DAT-005 — Sensitive data**

The platform shall support detection and removal of sensitive data before dataset approval.

**DAT-006 — Secret protection**

The platform shall prevent known passwords, access tokens, and private keys from entering approved training datasets.

**DAT-007 — Data validation**

The platform shall check training records for required fields, valid associations, and permitted scope access.

**DAT-008 — Duplicate records**

The platform shall identify duplicate training examples.

**DAT-009 — Data approval**

The platform shall support an approval state for training records.

Unapproved records shall not enter an approved dataset.

**DAT-010 — Dataset versions**

The platform shall create identifiable dataset versions.

The platform shall preserve the contents of each approved dataset version until authorized removal.

**DAT-011 — Dataset reproducibility**

Each dataset version shall identify its source records and transformation configuration.

**DAT-012 — Dataset exclusion**

The platform shall let authorized users exclude records from subsequent training operations.

**DAT-013 — Dataset export**

The platform shall support export in documented formats suitable for Python training frameworks.

The initial interchange format shall support JSON Lines.

JSON Lines is a text format that stores one structured record on each line.

## 8.3 Training example preparation

**DAT-014 — Supervised examples**

The platform shall generate supervised training examples from approved corrections.

**DAT-015 — Preference examples**

The platform shall generate preference pairs from approved branch comparisons.

**DAT-016 — Common context**

Each preference pair shall identify the common context of its preferred and rejected outputs.

**DAT-017 — Comparable outputs**

The platform shall check that preference outputs are suitable for comparison.

The platform shall not treat an incomplete output as an incorrect output without supporting feedback.

**DAT-018 — Corrected continuations**

The platform shall support training examples that contain a valid reasoning prefix and a corrected continuation.

**DAT-019 — Training token selection**

The platform shall support selection of the output tokens that contribute to the training calculation.

The platform shall not require all context tokens to contribute to this calculation.

**DAT-020 — Step-level examples**

The platform shall generate step-level evaluation examples from approved reasoning labels.

**DAT-021 — Outcome examples**

The platform shall generate outcome-based examples from verified execution results.

**DAT-022 — Contradictory feedback**

The platform shall identify contradictory feedback before dataset approval.

**DAT-023 — Evaluation separation**

The platform shall maintain separate training and evaluation datasets.

The platform shall prevent known duplicate examples from entering both datasets.

**DAT-024 — Related example separation**

The platform shall keep branches from the same source task together during dataset partitioning when separation could cause evaluation contamination.

**DAT-025 — Data rights**

The platform shall exclude records that lack authorization for the selected training purpose.

**DAT-026 — Teacher feedback preparation**

The platform shall convert approved teacher corrections into supervised examples. It shall convert approved teacher preferences into preference pairs.

The platform shall support step-level labels and verified outcome records from teaching sessions.

**DAT-027 — Distillation records**

The platform shall let a teacher supply a preferred solution or reasoning continuation for student training.

The platform shall identify teacher-generated content separately from student-generated content.

The platform shall not require access to private teacher reasoning, teacher weights, or teacher token probabilities.

**DAT-028 — Training format compatibility**

The platform shall prepare teacher-generated examples with the student tokenizer and model format.

The platform shall retain the context necessary to interpret corrections and preference pairs.

The platform shall exclude unavailable or incompatible data rather than fabricate it.

**DAT-029 — Teacher data approval**

The platform shall apply DAT-009 and the applicable scope policy to teacher-generated records.

The platform may approve records automatically when a user authorizes the approval criteria.

The teacher shall not bypass those criteria.

**DAT-030 — Independent evaluation data**

The platform shall prevent teaching tasks, their branches, and their derived examples from entering the independent evaluation dataset for the same training operation.

The platform shall restrict teacher access to protected evaluation answers during training data generation.

# 9. Model Training Requirements

## 9.1 Training engine

**TRN-001 — LoRA training**

The platform shall support LoRA training for compatible base models.

**TRN-002 — Base model preservation**

The platform shall not modify the original base model weights during LoRA training.

**TRN-003 — Quantized training**

The platform shall support QLoRA for compatible model architectures.

**TRN-004 — Supervised training**

The platform shall support SFT with approved training examples.

**TRN-005 — Preference training**

The platform shall support DPO with approved preference pairs.

**TRN-006 — Process reward training**

The platform shall support training of a separate PRM from approved step-level evaluation data.

**TRN-007 — Reinforcement learning**

The platform shall support GRPO with compatible models and documented reward functions.

**TRN-008 — Training methods**

The platform shall identify the training methods available for the selected model.

The platform shall prevent unsupported training operations.

**TRN-009 — Training framework reuse**

The platform shall use the locally installed Unsloth as the initial training framework.

The platform shall reuse its supported PyTorch, Transformers, PEFT, and TRL functions when applicable.

Integration of alternative training engines is deferred until the project satisfies the initial integration acceptance conditions in section 23.7.

**TRN-010 — Independent framework selection**

The platform shall permit replacement of a training framework without changes to the reasoning record format.

**TRN-031 — Local training environment**

The project shall use the existing Unsloth Python environment for initial training.

The project shall verify the training methods and model formats that this environment supports.

The project shall not claim support for a training method until actual execution supplies the necessary evidence.

**TRN-032 — Inference and training compatibility**

The project shall identify a compatible Gemma 2B base model for Unsloth training and llama.cpp inference.

The project shall verify the model identity, tokenizer, and adapter conversion before it activates a trained adapter.

The project shall use existing compatible model files or authorized local conversion operations.

The project shall preserve the original model files.

## 9.2 Training configuration

**TRN-011 — Configurable training**

The platform shall support configuration of applicable training parameters.

These parameters shall include:

| Parameter | Purpose |
|---|---|
| Base model | Model that receives adaptation |
| Training method | Method that determines parameter changes |
| Target scope | Scope that owns the resulting adapter |
| Dataset version | Approved training data |
| Sequence length | Maximum tokens in a training sequence |
| Batch size | Number of examples processed together |
| Learning rate | Magnitude of training changes |
| Training steps | Maximum number of parameter updates |
| LoRA rank | Capacity of the adapter |
| LoRA scaling | Relative magnitude of adapter updates |
| Target modules | Model components that receive adaptation |
| Random seed | Initial value for random operations |
| Checkpoint interval | Frequency of training state storage |
| Device selection | Hardware available to training |

**TRN-012 — Configuration validation**

The platform shall check training configuration before execution.

**TRN-013 — Model compatibility**

The platform shall check base model architecture, tokenizer, and adapter compatibility before training.

**TRN-014 — Scope compatibility**

The platform shall check dataset access and scope permissions before training.

**TRN-015 — Resource configuration**

The platform shall support configuration of GPU memory and system memory limits where the training framework permits configuration.

**TRN-016 — Training profiles**

The platform shall support reusable configurations for compatible training operations.

**TRN-017 — Training sequence length**

The platform shall permit independent configuration of inference context capacity and training sequence length.

**TRN-018 — Training continuation**

The platform shall support continuation of a compatible existing adapter.

The platform shall record the original adapter version.

## 9.3 Training execution

**TRN-019 — Manual execution**

The platform shall let authorized users start a training operation.

**TRN-020 — Scheduled execution**

The platform shall support scheduled training under an authorized policy.

**TRN-021 — Training thresholds**

The platform shall support configuration of the minimum approved data necessary to start automatic training.

**TRN-022 — Training authorization**

The platform shall not start automatic training unless an authorized policy permits training.

**TRN-023 — Training progress**

The platform shall display the status and applicable metrics of an active training operation.

**TRN-024 — Training cancellation**

The platform shall let authorized users cancel an active training operation.

**TRN-025 — Training recovery**

The platform shall support recovery from a compatible training checkpoint.

**TRN-026 — Training failure**

The platform shall record training failures and their available diagnostic information.

**TRN-027 — Training records**

Each completed training operation shall identify these data:

- Training scope.
- Source dataset versions.
- Base model.
- Parent adapter, if applicable.
- Training framework and version.
- Training configuration.
- Hardware configuration.
- Training metrics.
- Resulting artifacts.

**TRN-028 — Training isolation**

A failed or cancelled training operation shall not modify an active adapter.

**TRN-029 — Training completion**

The platform shall register a completed adapter as a candidate adapter.

The platform shall not activate a candidate adapter before approval.

**TRN-030 — Training reproducibility**

The platform shall preserve sufficient configuration and provenance to repeat a training operation.

The platform shall not guarantee identical numerical results across different hardware.

# 10. Model Evaluation Requirements

**EVL-001 — Independent evaluation**

The platform shall evaluate a candidate adapter against data that does not enter its training operation.

**EVL-002 — Base model comparison**

The platform shall support comparison between a candidate adapter and its base model.

**EVL-003 — Previous version comparison**

The platform shall support comparison between a candidate adapter and an approved adapter.

**EVL-004 — Evaluation criteria**

The platform shall support these evaluation criteria:

| Criterion | Measurement |
|---|---|
| Correctness | Percentage of tasks with correct results |
| Reasoning efficiency | Tokens necessary to obtain an acceptable result |
| Reasoning quality | Evaluation of intermediate reasoning |
| Instruction compliance | Percentage of satisfied instructions |
| Tool execution accuracy | Correct use of tools |
| Regression | Difference from established results |
| Scope performance | Performance on scope-specific tasks |
| General performance | Performance on general tasks |
| Context performance | Performance at specified context lengths |
| Resource consumption | Memory and processing requirements |

**EVL-005 — Acceptance configuration**

The platform shall let authorized users configure acceptance thresholds before evaluation.

**EVL-006 — Evaluation repeatability**

The platform shall record the evaluation dataset, model, adapter, parameters, and environment.

**EVL-007 — Evaluation evidence**

The platform shall preserve the actual results of evaluation operations.

**EVL-008 — Failure visibility**

The platform shall identify failed evaluation criteria.

**EVL-009 — Human review**

The platform shall let authorized users examine individual evaluation results.

**EVL-010 — Scope-specific acceptance**

The platform shall support different acceptance criteria for different training scopes.

**EVL-011 — General regression protection**

The platform shall evaluate applicable general model capabilities before adapter deployment.

**EVL-012 — Reward model validation**

The platform shall evaluate a PRM against independent step-level evaluation data.

**EVL-013 — Reward function definition**

The platform shall document the criteria that each automated reward function measures.

**EVL-014 — Evaluation limitations**

The platform shall identify evaluation criteria that lack sufficient evidence.

The platform shall not represent an unverified criterion as a successful result.

## 10.1 Model benchmarks

**EVL-015 — Benchmark suite integration**

The platform shall use [gBench](https://github.com/google-deepmind/gbench) for initial model benchmarks.

The platform shall use its documented command-line interface and result formats.

The project shall reuse existing gBench scoring functions. The project shall not implement a duplicate benchmark suite.

The initial integration shall use gBench remote endpoint mode with the local llama.cpp server and the applicable local tokenizer.

The project shall verify the compatibility of the local server, checkout, and selected benchmark functions.

The project shall report unsupported functions. The project shall not silently substitute a different inference engine.

Reference documentation:

- [Remote endpoint mode](https://github.com/google-deepmind/gbench/blob/main/docs/remote-endpoints.md)
- [Capability evaluations](https://github.com/google-deepmind/gbench/blob/main/docs/eval-suites.md)
- [Golden Set](https://github.com/google-deepmind/gbench/blob/main/docs/golden-set.md)
- [Serving performance](https://github.com/google-deepmind/gbench/blob/main/docs/performance.md)
- [Results](https://github.com/google-deepmind/gbench/blob/main/docs/results.md)

**EVL-016 — Benchmark profiles**

The platform shall provide a small default benchmark profile for Gemma 2B.

The profile shall contain these applicable checks:

| Check | Purpose |
|---|---|
| Golden Set smoke tests | Identify basic capability and interface failures |
| Selected academic evaluations | Measure general knowledge, reasoning, mathematics, and coding capabilities |
| Custom held-out evaluations | Measure the learning objectives of the selected scope |
| Quick serving performance benchmark | Measure request latency and generation rate |

The project shall select tasks that the reference model and inference interface support.

The platform shall let authorized users configure the selected suites, task count, input and output limits, and number of repetitions.

Full benchmark sweeps, stress certification, multimodal suites, and the GemmaClaw agent quality suite are not initial integration requirements.

**EVL-017 — Baseline measurements**

Before the first training operation for a benchmark profile, the platform shall measure the unmodified student base model without an adapter.

Before subsequent training, the platform shall retain or measure the applicable pre-training adapter configuration.

After training, the platform shall measure the candidate adapter with the same base model.

The platform shall compare the candidate against the base model and the pre-training configuration.

The platform may reuse a recorded baseline if all conditions necessary for comparison remain the same.

**EVL-018 — Comparable measurement conditions**

The platform shall use the same benchmark profile, task identifiers, scoring rules, and evaluation limits for each comparison.

The platform shall record these data for each measurement:

- Model identity, tokenizer, quantization, and adapter version.
- gBench revision and applicable dataset versions.
- Inference engine version, chat template, and generation parameters.
- Context capacity, input limits, output limits, and random seeds when supported.
- Hardware, device selection, concurrency, and cache policy.
- Repetition count and applicable warm-up conditions.

The platform shall identify differences that prevent a valid comparison.

The platform shall not attribute results to adapter training if uncontrolled configuration changes prevent that conclusion.

**EVL-019 — Capability measurements**

The platform shall record the capability score and applicable task results for each selected suite.

The platform shall record the number of correct, incorrect, failed, and excluded tasks where applicable.

The platform shall distinguish capability failures from benchmark infrastructure failures.

The platform shall calculate the score difference from each applicable baseline.

For percentage scores, the platform shall report the difference in percentage points.

The platform shall not report an absent score as zero or as a successful result.

**EVL-020 — Scoped capability benchmarks**

The platform shall support an independent benchmark profile for each training scope.

The platform shall use authorized scope-specific tasks and a general capability benchmark to evaluate scope-specific adapters.

The platform shall support gBench custom JSON Lines datasets where the required scoring method is compatible.

The platform shall preserve the scope association and data provenance of all custom evaluation records.

The platform shall enforce scope access and data transmission restrictions during benchmark execution.

**EVL-021 — Evaluation data isolation**

The platform shall exclude benchmark tasks, expected answers, and their derived records from training data.

The platform shall apply DAT-023, DAT-024, and DAT-030 to benchmark data.

The platform shall prevent the teacher agent from using protected evaluation answers to generate training examples.

The platform shall support a separate final held-out evaluation when repeated candidate selection uses the same development benchmark.

The platform shall report known or suspected data contamination.

**EVL-022 — Evidence of improvement**

The platform shall let authorized users define a primary improvement criterion, a minimum improvement threshold, and maximum permitted regressions before training.

The platform shall apply these criteria to the same benchmark tasks for the candidate and its applicable baselines.

The platform shall support correctness, task success, and reasoning efficiency as improvement criteria.

A reduction in generated tokens shall count as an improvement only if the result satisfies the applicable correctness criteria.

The platform shall not claim improvement from training loss, teacher agreement, or serving speed alone.

**EVL-023 — Measurement repeatability**

The platform shall support repeated benchmark measurements.

The platform shall report the sample count and applicable variation statistics.

The platform shall distinguish a measured improvement from a difference that is too small to establish improvement under the configured criteria.

A small smoke test shall not constitute evidence of general model improvement.

The project shall use a representative held-out task set for claims of model improvement.

**EVL-024 — Adapter approval**

The platform shall apply the configured benchmark acceptance criteria before it approves a candidate adapter.

The platform shall not automatically approve an adapter if a required measurement fails, is absent, or is not comparable.

The platform shall preserve the previous approved adapter when a candidate fails acceptance.

The platform shall report the failed criteria and preserve the actual benchmark results.

**EVL-025 — Benchmark records and comparison**

The platform shall preserve the original gBench result files and associate them with the applicable model, adapter, scope, and training operation.

The platform shall display the base model, pre-training adapter, and candidate results side by side.

The platform shall display score differences, serving performance differences, acceptance status, and missing measurements.

The platform shall preserve the benchmark history across adapter versions.

**EVL-026 — Benchmark control**

The platform shall let authorized users start, examine, and cancel a benchmark.

The platform shall support benchmark execution as part of the authorized autonomous training cycle.

The platform shall preserve completed measurements if an operation stops.

The platform shall not treat incomplete measurements as sufficient evidence for adapter approval.

**EVL-027 — Benchmark dependencies and data rights**

The project shall document the gBench revision, required dependencies, applicable licenses, and supported benchmark profiles.

The project shall use the existing checkout and available local data where possible.

The project shall request owner authorization before it downloads additional model weights or benchmark datasets that are not available locally.

The project shall not transmit protected evaluation data to an external service without authorization.

# 11. Adapter Management Requirements

**ADP-001 — Adapter registration**

The platform shall maintain a record for each model adapter.

**ADP-002 — Adapter identity**

Each adapter shall have a unique identifier and version.

**ADP-003 — Adapter provenance**

Each adapter shall identify its base model, source datasets, training scopes, and training configuration.

**ADP-004 — Adapter lifecycle**

The platform shall support these adapter states:

| State | Meaning |
|---|---|
| Candidate | Training completes. Approval is pending. |
| Evaluated | Evaluation results are available. |
| Approved | An authorized policy or user approves the adapter. |
| Active | An inference configuration uses the adapter. |
| Retired | New inference operations cannot select the adapter. |
| Rejected | The adapter does not receive approval. |

**ADP-005 — Deployment approval**

The platform shall require authorized approval before adapter activation.

**ADP-006 — Compatibility check**

The platform shall check model and inference engine compatibility before adapter activation.

**ADP-007 — Adapter selection**

The platform shall select an adapter according to the authorized scope policy.

**ADP-008 — Manual selection**

The platform shall let authorized users select a compatible adapter manually.

**ADP-009 — Adapter replacement**

The platform shall support replacement of an active adapter with an approved version.

**ADP-010 — Rollback**

The platform shall support restoration of a compatible earlier adapter version.

**ADP-011 — Base model restoration**

The platform shall let authorized users perform inference without an adapter.

**ADP-012 — Adapter export**

The platform shall support export of trained adapters in documented formats.

**ADP-013 — Inference conversion**

The platform shall support adapter conversion for compatible inference engines.

The platform shall support the GGUF adapter format for compatible llama.cpp models.

**ADP-014 — Adapter integrity**

The platform shall check adapter integrity before activation.

**ADP-015 — Active configuration**

The platform shall display the active base model and adapter versions.

**ADP-016 — Activation safety**

The platform shall preserve active inference operations when it changes an adapter.

The platform shall use the new adapter only at a compatible operation boundary.

**ADP-017 — Failed activation**

The platform shall preserve the previous valid configuration if adapter activation fails.

**ADP-018 — Unauthorized adapter use**

The platform shall prevent activation of an adapter outside its authorized scopes.

# 12. Continuous Model Improvement Requirements

**LRN-001 — Feedback cycle**

The platform shall support this continuous improvement sequence:

1. Generate reasoning branches.
2. Collect human or teacher feedback.
3. Collect applicable execution evidence.
4. Prepare training examples.
5. Approve a dataset version.
6. Train a candidate adapter.
7. Evaluate the candidate adapter.
8. Approve or reject the candidate adapter.
9. Activate an approved adapter.
10. Collect additional feedback.

**LRN-002 — Independent learning cycles**

The platform shall support an independent improvement cycle for each training scope.

**LRN-003 — Automatic branch evaluation**

The platform shall support automatic branch evaluation with an approved reward model.

**LRN-004 — Evaluation transparency**

The platform shall display the source and value of each available branch score.

**LRN-005 — Human override**

The platform shall let an authorized user override automatic branch selection.

**LRN-006 — Verified outcomes**

Automatic outcome rewards shall use documented evidence criteria.

**LRN-007 — Reasoning efficiency**

The platform shall support rewards that reduce unnecessary reasoning.

The platform shall not reward shorter reasoning without consideration of correctness.

**LRN-008 — Training stability**

The platform shall not modify an active adapter after each individual feedback operation.

**LRN-009 — Automatic deployment**

The platform may activate adapters automatically under an explicitly authorized deployment policy.

The platform shall enforce all applicable acceptance criteria.

**LRN-010 — Learning interruption**

The platform shall let authorized users disable automatic training and automatic deployment independently.

## 12.1 Autonomous teacher-guided improvement

**LRN-011 — Autonomous training cycle**

The platform shall support a complete teacher-guided improvement cycle without human input at each step.

The cycle shall use an authorized teaching and training policy. It shall include these operations:

1. Select an authorized task and student adapter version.
2. Generate student reasoning branches.
3. Let the teacher examine, select, reject, and correct the branches.
4. Continue student reasoning from the selected checkpoint.
5. Collect feedback and applicable execution evidence.
6. Prepare and approve training data under the applicable policy.
7. Train a candidate LoRA adapter for the student.
8. Evaluate the candidate against independent data.
9. Approve or reject the candidate under the applicable policy.
10. Activate an approved adapter if the deployment policy permits activation.
11. Repeat within the configured limits.

**LRN-012 — Scope isolation**

Each autonomous training cycle shall have an explicit target scope.

The platform shall enforce SCP-016 through SCP-028 and SCP-029 through SCP-042 for all teacher operations and derived artifacts.

**LRN-013 — Student-only adaptation**

The platform shall train the selected student adapter.

The platform shall not modify the teacher model, base student model, or unrelated adapters.

**LRN-014 — Independent evaluation**

The platform shall evaluate the student without teacher guidance on independent tasks before adapter approval.

The platform shall compare the candidate with the base model and previous approved adapter when applicable.

The platform shall not use teacher agreement as the sole acceptance criterion for tasks with independently verifiable results.

**LRN-015 — Acceptance failure**

The platform shall reject or retain as inactive a candidate that fails an acceptance criterion.

The platform shall preserve the previous approved adapter.

**LRN-016 — Stop conditions**

The platform shall let authorized users configure stop conditions for the autonomous cycle.

The platform shall stop when the task limit, training limit, cost limit, or specified acceptance target occurs.

The platform shall pause when repeated failures or insufficient approved data prevent safe continuation.

**LRN-017 — Training authorization**

The platform shall apply TRN-022, DAT-009, ADP-005, and the deployment policy to autonomous operations.

The platform shall support separate authorization for teaching, dataset approval, training, and adapter activation.

**LRN-018 — Cycle records**

The platform shall record the tasks, teacher decisions, dataset versions, student adapter versions, evaluation results, and stop conditions for each cycle.

**LRN-019 — Resource separation**

The platform shall support independent teacher and student inference endpoints and resource configurations.

The platform shall not require the teacher model to reside on the student's training hardware.

# 13. User Interface Requirements

## 13.1 Graphical interface

**UI-001 — Reasoning graph**

The graphical interface shall display reasoning branches as a tree or graph.

**UI-002 — Branch relationships**

The graphical interface shall display parent and child relationships between branches.

**UI-003 — Branch status**

The graphical interface shall display the current state of each branch.

**UI-004 — Reasoning editor**

The graphical interface shall let the user examine and modify permitted reasoning text.

**UI-005 — Feedback controls**

The graphical interface shall provide controls for preference, correction, rejection, and outcome evaluation.

**UI-006 — Scope management**

The graphical interface shall let authorized users manage training scopes.

**UI-007 — Training management**

The graphical interface shall let authorized users configure, start, examine, and cancel training operations.

**UI-008 — Dataset examination**

The graphical interface shall let authorized users examine and approve training records.

**UI-009 — Adapter management**

The graphical interface shall display adapter versions, scope associations, and evaluation results.

**UI-010 — Evaluation comparison**

The graphical interface shall display comparative model evaluation results.

**UI-011 — Resource display**

The graphical interface shall display resource measurements that the runtime makes available.

**UI-012 — Error display**

The graphical interface shall display actionable error information.

**UI-013 — Operation confirmation**

The graphical interface shall require confirmation for operations that can permanently remove data.

**UI-018 — Teaching controls**

The graphical interface shall display the teacher identity, student model, active scope, control owner, teaching progress, and available resource limits.

The interface shall let an authorized user start, pause, cancel, or take control of a teaching session.

The interface shall distinguish teacher corrections from student output and human corrections.

## 13.2 Terminal interface

**UI-014 — Terminal control**

The platform shall provide terminal controls through the Pi extension.

**UI-015 — Terminal status**

The platform shall display the active reasoning mode, training scope, and adapter configuration.

**UI-016 — Graphical interface access**

The platform shall let the user open the graphical interface from Pi.

**UI-017 — Interface consistency**

The graphical and terminal interfaces shall use the same authoritative application state.

**UI-019 — Terminal teaching control**

The Pi extension shall let authorized users start, stop, and examine a teaching session without the graphical interface.

# 14. Data Persistence Requirements

**PER-001 — Persistent records**

The platform shall preserve approved persistent records across application restarts.

**PER-002 — Reasoning history**

The platform shall preserve reasoning branch relationships and feedback history.

**PER-003 — Training history**

The platform shall preserve training configurations, results, and artifact associations.

**PER-004 — Schema version**

The platform shall identify the version of each persistent data format.

**PER-005 — Data migration**

The platform shall support migration of compatible earlier data formats.

**PER-006 — Migration safety**

The platform shall preserve source data if migration fails.

**PER-007 — Backup**

The platform shall support backup of persistent application data.

**PER-008 — Restoration**

The platform shall support restoration from a compatible backup.

**PER-009 — Retention**

The platform shall support configurable data retention policies for training scopes.

**PER-010 — Deletion**

The platform shall support authorized deletion of retained data.

**PER-011 — Integrity**

The platform shall identify corrupt or incomplete persistent records.

**PER-012 — Concurrent modification**

The platform shall prevent conflicting record modifications from causing silent data loss.

# 15. Security Requirements

**SEC-001 — Local communication**

The platform shall restrict local communication interfaces to authorized clients.

**SEC-002 — Remote access**

The platform shall require explicit configuration before it accepts remote connections.

**SEC-003 — Authentication**

The platform shall authenticate users when multiple users can access protected resources.

**SEC-004 — Authorization**

The platform shall check authorization before protected operations.

**SEC-005 — Credential protection**

The platform shall store credentials through an appropriate protected storage mechanism.

**SEC-006 — Secret exclusion**

The platform shall prevent known credentials from entering diagnostic records and exported datasets.

**SEC-007 — Remote transmission**

The platform shall require authorization before transmission of protected data to an external service.

**SEC-008 — Access records**

The platform shall record security-relevant operations.

**SEC-009 — Audit records**

The platform shall preserve audit records according to the applicable retention policy.

**SEC-010 — Input validation**

The platform shall validate data at external communication boundaries.

**SEC-011 — Artifact validation**

The platform shall validate imported model adapters and training artifacts before use.

**SEC-012 — Model output restrictions**

The platform shall treat model-generated instructions as untrusted data.

**SEC-013 — Permission boundaries**

The platform shall prevent model output from changing permissions or approval policies.

**SEC-014 — Resource isolation**

The platform shall prevent one training scope from accessing another scope through temporary files or inference state.

**SEC-015 — Shared adapter restrictions**

The platform shall not expose a shared adapter to a user who lacks authorization for its applicable deployment scope.

**SEC-016 — External provider limitations**

The platform shall identify when an external provider can retain transmitted data.

**SEC-017 — Teacher access**

The platform shall authenticate and authorize the teacher as a separate client.

The platform shall restrict its access to the specified sessions, scopes, and operations.

The platform shall reject attempts to increase its own permissions or approve operations outside the applicable policy.

**SEC-018 — Teacher revocation**

The platform shall let authorized users revoke teacher access.

The platform shall reject subsequent commands and stop unauthorized continuation.

**SEC-019 — Untrusted teaching content**

The platform shall treat teacher messages and student output as untrusted data.

Neither may change the approval policy, resource limits, or evaluation criteria through a reasoning instruction.

# 16. Performance and Resource Requirements

**PRF-001 — Resource measurement**

The platform shall record applicable measurements for inference and training operations.

**PRF-002 — Inference measurements**

The platform shall support measurement of:

- Prompt processing rate.
- Generation rate.
- Time to first token.
- Branch generation duration.
- Cache reuse.
- GPU memory consumption.
- System memory consumption.

**PRF-003 — Training measurements**

The platform shall support measurement of:

- Training duration.
- Training loss.
- Reward values, when applicable.
- GPU memory consumption.
- System memory consumption.
- Completed training steps.

**PRF-004 — Branch resource control**

The platform shall limit active branches according to available resources and configured limits.

**PRF-005 — Resource contention**

The platform shall support independent scheduling of inference and training operations.

**PRF-006 — GPU allocation**

The platform shall permit separate GPU selection for inference and training when supported.

**PRF-007 — Multi-GPU operation**

The platform shall use multi-GPU functions that the selected runtime supports.

The platform shall not assume that separate GPU memory devices form one continuous memory device.

**PRF-008 — Resource exhaustion**

The platform shall report insufficient resources without corruption of persistent data.

**PRF-009 — Reduced operation**

The platform shall permit sequential generation when parallel generation exceeds resource limits.

**PRF-010 — Performance baseline**

The project shall establish reference performance measurements on documented hardware.

**PRF-011 — Performance acceptance**

The project shall define measurable performance acceptance criteria before a production release.

**PRF-012 — Reference hardware**

The initial reference environment shall use the installed tools in section 2.2 and shall include:

| Component | Reference configuration |
|---|---|
| Operating system | Windows |
| Processor | AMD Ryzen 7 9800X3D |
| Primary GPU | NVIDIA RTX 4090, 24 GB VRAM |
| Secondary GPU | NVIDIA RTX 3080, 12 GB VRAM |
| System memory | 128 GB |

This configuration does not establish compatibility with all model sizes or training configurations.

**PRF-013 — Serving benchmark measurements**

The platform shall use the applicable gBench quick serving benchmark with llama.cpp.

The platform shall record the following measurements when the server and benchmark interface supply the necessary data:

- Time to first token (TTFT): time from request submission to the first output token.
- Inter-token latency (ITL): time between output tokens.
- Output tokens per second and completed requests per second.
- Total request duration and request failure rate.
- Median and applicable latency percentiles.
- GPU memory and system memory use when available from local measurements.

The platform shall report unavailable measurements.

The platform shall use comparable workload sizes, concurrency, cache conditions, and hardware for each model configuration.

The platform shall report serving performance separately from model capability.

# 17. Reliability and Error Handling Requirements

**REL-001 — Failure isolation**

A failure in one reasoning branch shall not corrupt another branch.

**REL-002 — Training failure isolation**

A training failure shall not prevent unrelated inference operations when sufficient resources remain available.

**REL-003 — Connection recovery**

The platform shall support recovery after communication interruptions.

**REL-004 — Persistent data recovery**

The platform shall preserve valid persistent records after an unexpected process termination.

**REL-005 — Partial result preservation**

The platform shall preserve available reasoning output when a generation operation fails or stops.

**REL-006 — Error identification**

The platform shall distinguish errors from successful operations.

**REL-007 — Diagnostic information**

The platform shall provide sufficient diagnostic information to identify the applicable failure.

**REL-008 — Retry control**

The platform shall prevent uncontrolled repeated operations after persistent failures.

**REL-009 — State consistency**

The platform shall restore a valid application state after an unsuccessful operation.

# 18. Documentation Requirements

## 18.1 Required documentation

**DOC-001 — Writing standard**

Project documentation shall follow ASD-STE100 Simplified Technical English.

The project shall define necessary technical terms in a glossary.

**DOC-002 — Canonical documentation**

The project shall maintain one authoritative documentation source for each subject.

**DOC-003 — Documentation inventory**

The project shall maintain these documents:

| Document | Required contents |
|---|---|
| README | Purpose, supported functions, installation, and initial operation |
| Software Requirements Specification | Functional and non-functional requirements |
| Architecture description | Components, responsibilities, boundaries, and data flow |
| Interface specification | Communication formats, commands, events, and errors |
| Data specification | Persistent records, formats, validation, and migration |
| Reasoning control guide | Generation, branching, correction, and continuation |
| Training guide | Supported training methods and configuration |
| Teacher integration guide | External agent API, authorization, control ownership, teaching policies, recovery, and autonomous training examples |
| Scope management guide | Scope creation, permissions, inheritance, and isolation |
| Adapter management guide | Selection, conversion, deployment, and rollback |
| Compatibility matrix | Supported models, engines, frameworks, and hardware |
| Security description | Trust boundaries, permissions, and protected data |
| Development guide | Development environment and contribution procedures |
| Verification plan | Functional verification methods and acceptance criteria |
| Verification report | Actual results, failures, and verification limitations |
| Benchmark guide | Local gBench setup, benchmark profiles, baseline procedure, scoring, comparison, and interpretation of results |
| Troubleshooting guide | Known failures and recovery procedures |
| Release notes | Changes, compatibility changes, and known limitations |

Related documents may share one file when the resulting structure remains clear.

## 18.2 Documentation maintenance

**DOC-004 — Documentation accuracy**

Documentation shall describe actual supported behavior.

**DOC-005 — Documentation synchronization**

A source change that modifies documented behavior shall include the applicable documentation change.

**DOC-006 — Interface documentation**

The project shall document all supported public interfaces.

**DOC-007 — Configuration documentation**

The project shall document each user-configurable parameter and its applicable limits.

**DOC-008 — Architecture decisions**

The project shall record architecture decisions that affect compatibility, security, data integrity, or significant component boundaries.

The project shall not require a separate decision document for routine implementation choices.

**DOC-009 — Known limitations**

The project shall document known limitations and unresolved compatibility conditions.

**DOC-010 — Verification status**

The project shall distinguish these verification states:

- Verified.
- Partially verified.
- Not verified.
- Failed.
- Not applicable.

**DOC-011 — Requirement traceability**

The project shall maintain associations between requirements and their verification evidence.

**DOC-012 — Implementation terminology**

Documentation identifiers shall not determine implementation names.

Implementation names shall describe their technical purpose.

**DOC-013 — Obsolete documentation**

The project shall remove or correct obsolete documentation.

**DOC-014 — Examples**

The project shall provide representative examples for supported user workflows.

**DOC-015 — Command validity**

Documentation shall provide complete commands that users can execute directly.

**DOC-016 — Unsupported behavior**

Documentation shall not represent proposed or unverified functions as available functions.

**DOC-017 — SRS implementation status**

The project shall maintain the implementation status and completion counts in section 21 of this SRS.

Each implementation agent shall update the applicable requirement records and overall summary after each work cycle and before each handover or commit that changes requirement status.

The project shall use actual verification evidence to calculate completion.

The project shall correct the status when new evidence invalidates a previous verification result.

# 19. Software Verification Requirements

## 19.1 Verification strategy

**TST-001 — Functional verification priority**

The project shall use functional requirement testing as the primary method of software verification.

**TST-002 — Observable behavior**

Functional tests shall verify behavior that a user or external component can observe.

**TST-003 — Requirement coverage**

Each mandatory requirement shall have an applicable verification method.

Verification methods shall include:

| Method | Purpose |
|---|---|
| Functional test | Check observable behavior |
| Integration test | Check communication between actual components |
| System test | Check a complete workflow |
| Performance measurement | Measure resource consumption and processing rate |
| Inspection | Examine documentation, configuration, or source restrictions |
| Analysis | Examine evidence for a specified property |
| Demonstration | Observe behavior in a representative environment |

**TST-004 — Requirement grouping**

One verification scenario may satisfy multiple related requirements.

The project shall not require a separate test for each requirement when one scenario supplies sufficient evidence.

**TST-005 — Independent evidence**

Tests shall provide evidence that does not depend on the implementation's assertion of success.

**TST-006 — Meaningful failure conditions**

Each functional test shall fail when the applicable required behavior does not occur.

**TST-007 — Actual execution**

Verification reports shall distinguish executed tests from tests that the project does not execute.

**TST-008 — Test result preservation**

The project shall preserve actual verification results.

**TST-009 — Verification limitations**

The project shall report requirements that lack sufficient verification evidence.

## 19.2 Unit and implementation test restrictions

**TST-010 — Limited unit tests**

The project shall limit unit tests to functions that require isolated verification.

**TST-011 — Unit test justification**

The project shall add an isolated unit test only when at least one of these conditions applies:

- A defect can cause a security violation.
- A defect can cause data loss or corruption.
- A function contains significant calculation or validation logic.
- A functional test cannot reliably reproduce a necessary failure condition.
- A functional test cannot isolate a necessary boundary condition.
- An isolated test provides necessary regression protection.

**TST-012 — Implementation independence**

Tests shall not depend on private function names, internal call sequences, or component structure without technical necessity.

**TST-013 — Refactoring tolerance**

A change to internal implementation shall not require changes to functional tests when observable behavior remains correct.

**TST-014 — Routine function exclusions**

The project shall not require dedicated unit tests for these functions unless TST-011 applies:

- Simple property access.
- Routine data assignments.
- Basic forwarding functions.
- Trivial constructors.
- Standard library behavior.
- Routine graphical components.
- Internal functions that existing functional tests verify sufficiently.

**TST-015 — Coverage metrics**

The project shall not use source line coverage as the sole measure of verification completeness.

The project shall not require an arbitrary coverage percentage.

**TST-016 — Duplicate verification**

The project shall not add tests that provide no additional meaningful evidence.

**TST-017 — Existing test protection**

The project shall preserve meaningful existing tests.

The project shall not remove valid verification solely to reduce test quantity.

**TST-018 — Test correctness**

The project shall not weaken an assertion to accommodate incorrect software behavior.

**TST-019 — Test corrections**

A change to a test expectation shall have a documented requirement or correctness basis.

**TST-020 — Test expansion**

The project shall extend an existing applicable test before it creates an unnecessary separate test.

## 19.3 Test environment

**TST-021 — Representative operation**

Functional verification shall use representative application configurations and workflows.

**TST-022 — Real inference verification**

The project shall execute initial functional inference tests with the installed llama.cpp engine and the reference model in section 2.2.

The project shall use the actual engine for the applicable inference functions.

**TST-023 — Real training verification**

The project shall execute a complete training, evaluation, and deployment workflow with the installed Unsloth and llama.cpp tools.

The project shall use the reference model in section 2.2 for initial verification.

**TST-024 — Reduced test models**

The project shall use Gemma 2B for local implementation and routine model-dependent functional verification.

The project shall identify the exact model version and local files before execution. The project shall record this information in the verification environment.

The project shall use small training datasets, limited training steps, and short contexts for routine functional tests.

The reference model shall exercise the same applicable application behavior as a larger model.

The project shall not represent the reference model as proof of larger model compatibility or reasoning quality.

**TST-025 — Target model verification**

The project shall verify model-specific compatibility separately from general application behavior.

**TST-026 — Controlled substitutes**

The project may use simulated external interfaces to reproduce specified failure conditions.

Simulated interfaces shall not constitute verification of actual inference or training capability.

**TST-027 — Test data protection**

Tests shall not require private project or team data.

**TST-028 — Verification isolation**

Tests shall not modify production datasets, production adapters, or unrelated user resources.

**TST-029 — Resource-intensive tests**

The project shall maintain a separate verification configuration for resource-intensive GPU operations.

Routine verification shall not require execution of a complete production training workload.

**TST-037 — Reference model limitations**

The project shall use explicit generated reasoning text or partial output for reference model tests when Gemma 2B does not expose a separate reasoning trace.

The project shall verify the applicable generation, selection, correction, and continuation behavior.

The project shall not fabricate a reasoning trace or claim verification of unsupported reasoning functions.

The project shall report any remaining model-specific verification condition.

**TST-038 — Local functional verification**

The project shall execute model-dependent verification on the owner-specified local Windows system.

The project shall record the actual tool versions, model identity, configuration, results, and evidence.

The project shall not substitute a simulated engine for the required initial inference and training integration tests.

The project shall use existing functional scenarios when they supply sufficient evidence. It shall not add separate tests for routine environment checks.

The project shall not require the owner-specific absolute paths or installed models for routine tests that do not use these resources.

**TST-039 — Benchmark integration verification**

The project shall execute at least one actual gBench comparison of Gemma 2B before and after Unsloth adapter training.

The project shall use the installed llama.cpp server for the measurements.

The project shall verify baseline recording, result comparison, scope isolation, and adapter acceptance with the applicable shared functional scenarios.

The project shall not require model improvement for a short integration test to pass.

The project shall verify acceptance and rejection behavior with controlled benchmark records when necessary.

Controlled records shall not constitute evidence that the model improves.

The project shall not add separate unit tests for each gBench metric when shared functional verification supplies sufficient evidence.

## 19.4 Continuous integration

**TST-030 — Routine verification**

CI shall execute the applicable routine functional tests.

**TST-031 — Hardware verification**

The project shall execute applicable hardware-dependent verification before it claims hardware compatibility.

**TST-032 — Regression verification**

The project shall execute applicable regression tests after changes to established behavior.

**TST-033 — Release verification**

A release shall identify the verification results necessary for its supported functions.

**TST-034 — Unexecuted tests**

The project shall not report an unexecuted test as successful.

**TST-035 — Failure reporting**

The project shall report failed tests and unresolved verification conditions.

**TST-036 — Teacher verification**

The project shall verify the teacher interface with an independently running agent and a supported student inference engine.

The project shall verify at least one complete teacher-guided training cycle with a compatible student model.

The project may use a small student model for this verification.

A controlled substitute may reproduce teacher failures and unauthorized requests. It shall not establish actual teacher-model compatibility.

The project shall use shared functional scenarios for human and teacher control where those scenarios supply sufficient evidence.

# 20. Functional Verification Scenarios

The following scenarios define the minimum functional verification groups.

Each group may contain multiple conditions and operations. The project shall add separate scenarios only when existing scenarios cannot provide sufficient evidence.

| ID | Scenario | Required result |
|---|---|---|
| FV-001 | Pi extension installation | The user can install, enable, and disable the extension. |
| FV-002 | Normal Pi operation | Pi operates normally when reasoning control is disabled. |
| FV-003 | Graphical synchronization | The interface displays applicable Pi session events and state. |
| FV-004 | Candidate generation | The platform generates the configured number of independent branches. |
| FV-005 | Reasoning selection | The platform continues the approved branch. Unapproved branches do not execute state-changing tools. |
| FV-006 | Reasoning correction | The platform preserves the original reasoning and uses the approved correction. |
| FV-007 | Recursive branching | The platform generates additional branches from a selected checkpoint. |
| FV-008 | State restoration | The platform restores compatible inference state or identifies the necessary reconstruction. |
| FV-009 | Cache invalidation | A reasoning change prevents reuse of invalid inference state. |
| FV-010 | Branch failure | A failed or cancelled branch does not corrupt another branch. |
| FV-011 | Capability enforcement | The platform prevents an unsupported inference operation and reports the limitation. |
| FV-012 | Tool authorization | The platform prevents unauthorized state-changing operations. |
| FV-013 | Feedback collection | The platform preserves feedback, original reasoning, corrections, and provenance. |
| FV-014 | Dataset preparation | The platform produces approved training examples with valid source associations. |
| FV-015 | Scope creation | Authorized users can create independent and related training scopes. |
| FV-016 | Scope selection | The platform applies the authorized scope for the active resource. |
| FV-017 | Scope isolation | Unauthorized users cannot examine or use data from another scope. |
| FV-018 | Scope inheritance | The platform includes only authorized inherited data. |
| FV-019 | Cross-scope transfer | The platform requires authorization and preserves source provenance. |
| FV-020 | Independent scoped training | Training changes the target scope adapter only. |
| FV-021 | Scoped adapter selection | The platform activates the adapter applicable to the authorized scope. |
| FV-022 | Adapter conflicts | The platform applies a documented selection policy or requests resolution. |
| FV-023 | Supervised training | The platform produces a usable adapter from approved supervised examples. |
| FV-024 | Preference training | The platform produces a usable adapter from approved preference pairs. |
| FV-025 | Process reward training | The platform produces and independently evaluates a reward model. |
| FV-026 | Reinforcement learning | The platform completes a supported training operation with documented reward criteria. |
| FV-027 | Training cancellation | The platform cancels training without modification of the active adapter. |
| FV-028 | Evaluation | The platform produces actual comparative evaluation results. |
| FV-029 | Deployment restrictions | The platform prevents activation of an unapproved or incompatible adapter. |
| FV-030 | Adapter rollback | The platform restores the selected earlier adapter configuration. |
| FV-031 | Training recovery | The platform restores a compatible training checkpoint. |
| FV-032 | Continuous improvement | The platform completes the authorized feedback, training, evaluation, and deployment sequence. |
| FV-033 | Resource exhaustion | The platform reports resource limits without corruption of data. |
| FV-034 | Application recovery | The platform restores persistent records after a restart. |
| FV-035 | Backup and restoration | The platform restores valid data from a compatible backup. |
| FV-036 | Data migration | The platform preserves valid data during a supported format migration. |
| FV-037 | Sensitive data protection | The platform prevents known test secrets from entering approved datasets. |
| FV-038 | Unauthorized communication | The platform rejects unauthorized client access. |
| FV-039 | Derived artifact review | The platform identifies adapters affected by removal of source data. |
| FV-040 | Long-context operation | The platform verifies a specified context capacity with a compatible model. |
| FV-041 | Performance measurement | The platform records actual inference and training measurements. |
| FV-042 | Documentation verification | The project documents supported behavior, interfaces, configuration, and limitations. |
| FV-043 | Independent teacher control | A separate agent connects to a student session, examines partial reasoning, selects and corrects a branch, and continues from the selected checkpoint. The original output remains available. |
| FV-044 | Teacher authorization and control transfer | The platform rejects an unauthorized scope, stale command, unapproved tool operation, and permission change. Human takeover prevents subsequent teacher commands. |
| FV-045 | Teacher failure and limits | A disconnected teacher, repeated command, or exhausted limit does not cause unapproved continuation, duplicate execution, or loss of valid records. |
| FV-046 | Teacher feedback and data isolation | The platform produces approved supervised, preference, and step-level records with teacher and student provenance. It excludes unauthorized data and independent evaluation examples. |
| FV-047 | Autonomous scoped training | A separate teacher guides a student through a complete authorized cycle without per-step human input. Training produces a candidate student adapter in the target scope. Independent evaluation controls activation. The base model, teacher model, and unrelated adapters remain unchanged. |
| FV-048 | Autonomous rejection and recovery | A candidate that fails acceptance remains inactive. The previous approved adapter remains available. The platform stops or pauses at the configured limit and preserves the cycle records. |
| FV-049 | Initial local integration | The installed Pi agent loads the extension. The installed llama.cpp engine generates and continues Gemma 2B output. Unsloth trains a scoped adapter. The project converts the adapter when necessary, loads it in llama.cpp, evaluates it, and verifies rollback. The original model files remain unchanged. |
| FV-050 | Model benchmark comparison | The local gBench checkout measures Gemma 2B through llama.cpp before and after training. The platform preserves original results, records comparable configurations, calculates capability and serving performance differences, and reports the applicable acceptance status. |
| FV-051 | Benchmark acceptance and isolation | The platform prevents automatic approval when a required score fails, is missing, or is not comparable. It rejects unauthorized scope access and excludes protected evaluation data from training. The previous approved adapter remains available. |

The scenario identifiers do not identify individual test files or implementation functions.

# 21. Requirements Progress Tracker and Verification Matrix

## 21.1 Overall implementation status

| Progress measure | Current value |
|---|---:|
| Overall implementation status | In progress |
| Total SRS requirements | 425 |
| Verified complete | 3 of 425 |
| Overall completion | 0.7% |
| Implemented, verification pending | 0 |
| In progress | 67 |
| Blocked | 0 |
| Deferred | 0 |
| Not started | 0 |
| Not assessed | 355 |
| Remaining requirements | 422 |
| Functional verification scenarios | 51 |
| Last tracker update | 2026-12-05 |

Initial tracker entry: The initial count of zero verified requirements did not establish that implementation work had not started. Static assessment at baseline `b96b9e77699e9784998295c4782474498a6b93db` found existing Baobab conversation and provider code. The baseline contained no Pi extension source. Section 21.2 records the local tool inventory. The inventory does not verify runtime compatibility. No application code or tests ran during that assessment.

Current foundation status: API and app TypeScript builds passed. The strict Pi extension source check passed against installed Pi 1.6.1 contracts with `--skipLibCheck`. The full declaration check still fails on diagnostics in installed dependency declarations. The Pi session-boundary runner passed its covered synthetic-data assertions.

Phase-one app compiler check (2026-11-28): the app-only `npm run build` ran in the existing pinned app image and exited 0; Vite transformed 2,500 modules. The preflight confirmed all five held-path pins; the three production code files were the app compilation inputs. It emitted dynamic-import/chunk-splitting warnings and a chunk-over-500-KiB warning. This was an app compiler check only; it started no API/Pi/model service and ran no test. Earlier API/app compiler and strict Pi source-check records apply only to their recorded source revisions.

Current section 23.2 evidence has distinct scopes: the app compiler pass above; an exact-byte R4 store check passed 40/40 assertions; and the actual PiSessionPanel rendered synthetic-client UI check passed 23/23 assertions with zero unexpected routes and cleanup verified. The R4 store source was SHA-256 checked before reader bind, then matched by response metadata, exact transfer length, and fatal UTF-8 decode; the browser did not compute its own digest. All Pi-session routes initiated by the UI check were intercepted with fixed synthetic responses; no API/server, Pi, provider, or model service was started. These selected checks do not complete section 23.2 or full FV-002. The local-draft source checker, strict app noEmit TSC, and offline Vite bundle results are recorded below; they do not verify React rendering for the draft.

Four full candidate-runner attempts failed overall. One completed an F16 generation but later failed an invalid live-terminal text assertion; that terminal event carries no cumulative text. Another failed cancellation-limit prefill with HTTP 429. Earlier full-runner failures and the failed ControlsOnly attempts remain in section 21.4. The corrected SyntheticStreamingOnly runner passed its own synthetic scope; it is not F16/model evidence. Real llama.cpp cancellation and full-context behavior remain unverified.

The multi-branch UI history remains distinct: r14/r16 did not observe Branch 2 streaming in the bounded window; R19 failed before connection; R21 driver timeout occurred before cell submission, while the separate R21 reader attempt saw no initial candidate state; R22-r2 reached active/pending/queued UI but stopped on an unknown notification before provider work. R23 passed actual Branch 1 cancellation, Branch 2 completion, and output retention; sibling streaming was observed by the store subscription only, not by DOM or cell poll. R24-r2 passed actual Stop all with both branches cancelled and one active provider request aborted, then actual Revoke cleared snapshot markers, candidate cards, capability, and connection state. R24 observed Branch 1 streaming in its UI trace; this does not establish sibling streaming. The later bounded review-controls check passed its 23 synthetic-client UI cases; it does not test Pi/server/model integration or explicitly refocus a rejected branch in the UI. The earlier two-call R24-r2 preload attempt lost REPL state before driver start and produced no product-runtime evidence. These selected flows do not establish real-model cancellation, full Pi context/PI-004, full FV-002, or section 23.2 acceptance. This paragraph describes the earlier verification scope. The table above gives the current requirement counts.
The section 23.1 serving-endpoint condition passed in one local gBench r4 run. The Unsloth import/device check passed its import and callable-symbol checks. It did not load a model or run training or generation.

A later source review found that `parseCandidateEvent` rejected live streaming cancel/stop control events with no delta. This can interrupt SSE consumption, but it is not proven to be the cause of the r14 Branch 2 timeout. The parser correction passed a refreshed app build and a focused actual `readPiSessionStream` consumer check. The check used five intercepted synthetic fetches, delivered 14 candidate events, and passed cancellation, stop-all, sibling-state, malformed-event, and finally-cleanup assertions. It did not contact the API/server or Pi and did not exercise product UI. No requirement status changed.

ARC-021 is In progress because the run saved its performance JSON, but sample quality and Windows locking limitations remain unverified. See the current ARC-021 tracker record. Only ARC-001, ARC-003, and PI-001 are Verified complete. No full FV-002, FV-049, or FV-050 result is claimed.

Evidence reconciliation (2026-12-03, source checkpoint `0140759`): 48 requirements moved to In progress based on linked implementation, design or bounded execution evidence. The three Verified complete requirements retain their prior disposition. Recent checks cover dataset identity, isolated catalog and audit behavior, synthetic restore, evaluation gates, and session framing and warnings. The production, live reconnect, training and release gates remain open. See §§21.2 and 21.4.

The overall completion percentage is 100 multiplied by the number of verified complete requirements, divided by the total number of unique SRS requirement identifiers. Round the result to one decimal place. Each requirement has equal weight. This percentage measures verified requirement completion. It does not measure development effort or time to release.

The full SRS requirement count includes deferred requirements. Deferral does not increase the completion percentage. The project shall not count verification scenarios as additional requirements. A scenario can verify multiple requirements.

The overall implementation status shall be Complete only when all requirements have verified complete status. If no requirement has an assessment, the status shall be Not assessed. If work remains and a blocker prevents all remaining work in the authorized scope, the status shall be Blocked. If all remaining requirements are deferred under an authorized policy, the status shall be Deferred. In all other cases with remaining work, the status shall be In progress.

Specification approval and implementation completion are separate states.

Current R21 reader-r4 update (2026-11-28): a separate browser cell passed Pair/form/code transfer, consent, approval, and connected state. Its candidate-start call returned HTTP 200, but neither the store nor DOM showed initial set/branch state before the bounded wait ended at candidate_initial_states_not_observed after 18,849 ms. No Cancel action or sibling assertion ran. Treat this as an unresolved candidate-state observation, not candidate acceptance; the earlier R21 driver timeout remains a separate orchestration-only failure. See section 21.4.

Current R22-r2 result (2026-11-28): after the reviewed readiness gate passed, store and DOM both showed set generation 1 active with Branch 1 pending and Branch 2 queued. The candidate command returned HTTP 200 and the Pi RPC completed, but helper 6 stopped on unknown_notification before a provider request or stream. Because that helper labels all notifications as warnings without severity and the notification text was not retained, do not call this a proven precondition failure or assign a cause. Branch Cancel, sibling completion, and later set controls were not tested. See section 21.4.

Current R23 result (2026-11-28): one selected synthetic one-set branch-cancel/sibling-completion flow passed. The actual Branch 1 Cancel action returned; Branch 1 was cancelled; Branch 2 completed; and both output regions were present. Fixture metrics were one request/one active before cancellation and two requests/one completion/one abort/zero failures afterward. Intermediate sibling streaming was observed only in the store subscription; visible incremental streaming is not established. This does not complete section 23.2. R22 unknown_notification remains a separate unresolved result. See section 21.4.

## 21.2 Requirement status tracker

The tracker shall contain one status for each requirement identifier. The project may use a range of identifiers in one row if all requirements in that row have the same status, applicable evidence, and remaining work.

| Status | Meaning |
|---|---|
| Not assessed | The project has not assessed implementation and evidence. |
| Not started | The project confirms that work on the requirement has not started. |
| In progress | Work or partial verification remains in progress. |
| Implemented, verification pending | The implementation is complete. Sufficient verification evidence is not available. |
| Verified complete | Actual verification evidence establishes that the full requirement is satisfied. |
| Blocked | A known condition prevents the next necessary operation. |
| Deferred | An authorized decision postpones the requirement. |

| Requirement identifiers | Count | Status | Evidence reference | Remaining work or limitation |
|---|---:|---|---|---|
| ARC-001 | 1 | Verified complete | `pi-baobab/src/extension.ts`; `pi-baobab/functional-tests/PiSessionBoundary.ps1`; `C:\Users\Akash\.codex\evidence\AGENT_pi-session-boundary-95a49317c8dd4b089e560998dfcecf79\result.txt` | Pi 1.6.1 installed and loaded the TypeScript extension through its supported extension interface. The actual RPC/API run passed. This verifies the public Pi extension integration slice. It does not verify controller, training, or full model operation. |
| ARC-002 | 1 | In progress | `README.md`; `src/App.tsx`; `src/store/useTreeStore.ts`; `src/hooks/useStreamingResponse.ts`; `src/api/providers/registry.ts`; `src/components/pi/PiSessionPanel.tsx`; `server/src/routes/piSessions.ts` | The Baobab panel uses existing interface and state. Browser checks confirm connected display, revoke, and fresh reauthorization. Transport reconnect and complete behavior remain unverified. |
| ARC-003 | 1 | Verified complete | pi-baobab/src/extension.ts; src/components/pi/PiSessionPanel.tsx; C:\Users\Akash\.codex\evidence\AGENT_baobab-23-2-build-20261126\api-typecheck-build-rerun-after-engine-restart.log; C:\Users\Akash\.codex\evidence\AGENT_baobab-23-2-build-20261126\app-typecheck-build.log | The Pi extension and graphical application use TypeScript. Both TypeScript builds passed. Runtime acceptance is tracked separately. |
| ARC-004 through ARC-005 | 2 | Not assessed | — | — |
| ARC-006 | 1 | In progress | `README.md`; `src/App.tsx`; `src/store/useTreeStore.ts`; `src/hooks/useStreamingResponse.ts`; `src/api/providers/registry.ts`; `src/components/pi/PiSessionPanel.tsx`; `server/src/routes/piSessions.ts` | The Baobab panel uses existing interface and state. Browser checks confirm connected display, revoke, and fresh reauthorization. Transport reconnect and complete behavior remain unverified. |
| ARC-007 through ARC-010 | 4 | Not assessed | — | — |
| ARC-011 | 1 | In progress | Pi extension source and §21.4 installed-Pi session evidence | Existing Pi session and context APIs are used for selected flows. Check remaining applicable execution, context and session functions. |
| ARC-012 | 1 | In progress | 1f17727; f3ad5c80f90b31d7bbc2ec64d108e79a5dc29c47:pi-baobab/docs/TRAIN-WORKER-BOUNDARY-REVIEW.md (historical file, blob 492bba5f129150453c5d2dfeea0c3df2dec7b1eb) | The bounded transport draft and fake worker fixture exist. Verify the documented interface against actual TypeScript and Python components. |
| ARC-013 through ARC-015 | 3 | Not assessed | — | — |
| ARC-016 | 1 | In progress | C:\Users\Akash\.codex\evidence\AGENT_preflight-summary.txt; C:\Users\Akash\.codex\evidence\AGENT_unsloth-runtime-import-20261126-r1_status.json; C:\Users\Akash\.codex\evidence\AGENT_unsloth-runtime-import-20261126-r1_operation-start.json; C:\Users\Akash\.codex\evidence\AGENT_unsloth-runtime-import-20261126-r2_status.json; C:\Users\Akash\.codex\evidence\AGENT_unsloth-runtime-import-20261126-r2_stdout.json; C:\Users\Akash\.codex\evidence\AGENT_unsloth-runtime-import-20261126-r2_stderr.txt; C:\Users\Akash\.codex\evidence\AGENT_unsloth-runtime-import-20261126-r2_cache-cleanup.json | Pi 1.6.1 loaded the extension. The Unsloth r2 import/device probe passed in Python 3.13.17. FastLanguageModel.from_pretrained, get_peft_model, for_training, SFTConfig, and SFTTrainer were callable. CUDA 13.0 saw RTX 4090 (CC 8.9) and RTX 3080 (CC 8.6). R1 failed before Python on unsupported New-Item -LiteralPath syntax. The pip check failure, GPU ordering warning, and two Torch deprecation warnings remain. No model loaded. No training or generation ran. Full Unsloth runtime and training compatibility remain unverified. See section 21.4. |
| ARC-017 | 1 | In progress | C:\Users\Akash\.codex\evidence\AGENT_preflight-summary.txt; C:\Users\Akash\.codex\tasks\pi-baobab-local-preflight.md; C:\Users\Akash\.codex\evidence\AGENT_pi-baobab-gemma2b-smoke-20261126-r4_status.json; C:\Users\Akash\.codex\evidence\AGENT_pi-baobab-gemma2b-smoke-20261126-r4_models.json; C:\Users\Akash\.codex\evidence\AGENT_pi-baobab-gemma2b-smoke-20261126-r4_completion.json; C:\Users\Akash\.codex\evidence\AGENT_gbench-gemma2b-endpoint-20261126-r4_result.txt | The F16 Gemma model passed one raw 8-token llama.cpp smoke. gBench r4 passed one Windows CPU serving configuration and saved its output. This confirms only that local serving path. No baseline, quality, instruction-following, controller, training, or full FV-049/FV-050 result is established. See section 21.4 and linked reports for the model warning, prior gBench failures, and evidence limits. |
| ARC-018 | 1 | In progress | `C:\Users\Akash\.codex\evidence\AGENT_preflight-summary.txt` | The specified path `D:\llama.cpp\llama` does not exist. The detected `llama-cli.exe` and `llama-server.exe` are in `D:\llama.cpp`. Keep the specified path in this SRS until configuration support and documentation are complete. |
| ARC-019 | 1 | In progress | `C:\Users\Akash\.codex\evidence\AGENT_preflight-summary.txt`; `C:\Users\Akash\.codex\evidence\AGENT_gemma2b-integrity-corrected.csv`; `C:\Users\Akash\.codex\evidence\AGENT_gemma-2b-f16.gguf`; `C:\Users\Akash\.codex\evidence\AGENT_pi-baobab-gemma2b-smoke-20261126-r4_status.json` | Nine HF files at pinned snapshot `9cf48e52b224239de00d483ec8eb84fb8d0f3a3a` passed cache integrity checks. The separate 5,018,535,424-byte F16 output (SHA256 `865C522D53F5E84C0A79B39789F43E829023F3D6DEA9D92F5DAD7451CBAC7E5A`) passed one exact llama.cpp load/list/raw 8-token smoke. This verifies only that run. Adapter loading, conversion parity, controller use, training compatibility, and general runtime compatibility remain unverified. The existing GGUF digest is `034B13A5431FB7C438BE09669DEF266835C938E5626774A3092A930109FD5ED7`; upstream expects `084eb1abf609fe1735c2631f818bd24e93d29428fd2ba096852012152e37d14b`. No pre-acquisition hash exists, so the cause is unknown. Keep that file held. |
| ARC-020 | 1 | Not assessed | — | — |
| ARC-021 | 1 | In progress | C:\Users\Akash\.codex\evidence\AGENT_gbench-gemma2b-endpoint-20261126-r1_result.txt; C:\Users\Akash\.codex\evidence\AGENT_gbench-gemma2b-endpoint-20261126-r2_result.txt; C:\Users\Akash\.codex\evidence\AGENT_gbench-gemma2b-endpoint-20261126-r3_result.txt; C:\Users\Akash\.codex\evidence\AGENT_gbench-gemma2b-endpoint-20261126-r4_result.txt; C:\Users\Akash\.codex\evidence\AGENT_gbench-gemma2b-endpoint-20261126-r4_status.json; C:\Users\Akash\.codex\evidence\AGENT_gbench-gemma2b-endpoint-20261126-r4_results\11-26-114131\summary.json; C:\Users\Akash\.codex\evidence\AGENT_gbench-gemma2b-endpoint-20261126-r4_results\11-26-114131\performance; C:\Users\Akash\.codex\evidence\AGENT_gbench-local-patch-bundle-20261126\MANIFEST.txt; D:\Projects\gbench | The Windows tokenizer regression test passed (1 passed, 0 skipped). R4 saved output for one successful local serving configuration. ARC-021 remains In progress because wider benchmark functions, repeatability, and Windows locking remain unverified. See section 21.4 and linked reports for r1-r4 outcomes, log-only metrics, test failures, patch provenance, and limitations. |
| PI-001 | 1 | Verified complete | `pi-baobab/package.json`; `pi-baobab/src/extension.ts`; `pi-baobab/functional-tests/PiSessionBoundary.ps1`; `C:\Users\Akash\.codex\evidence\AGENT_pi-session-boundary-95a49317c8dd4b089e560998dfcecf79\result.txt` | The actual Pi 1.6.1 CLI installed the package locally and loaded its extension. This verifies installation support. |
| PI-002 through PI-011 | 10 | In progress | pi-baobab/src/extension.ts; pi-baobab/docs/INTERFACE.md; pi-baobab/functional-tests/PiSessionBoundary.ps1; pi-baobab/functional-tests/PiCandidateBoundary.ps1; src/components/pi/PiSessionPanel.tsx; server/src/routes/piSessions.ts | The first-slice implementation remains partial. Selected session-boundary, API/Pi, synthetic-branch, client-parser/store, and pairing checks provide bounded evidence only. R23 verified Branch 1 cancellation and Branch 2 completion/output retention; sibling streaming was store-only. R24-r2 verified Stop all and Revoke in its selected synthetic UI flow. The panel-local candidate-output draft is implemented and passed the R5 source checker (24 cases/317 assertions across 15 pure-helper test cases, 4 static-wiring test cases, 3 actual-handler test cases exercising four actual handler functions, and 2 actual store-subscriber test cases using in-memory doubles; seven source pins), strict app noEmit TSC with skipLibCheck, and one offline Vite bundle. These do not verify React rendering/browser interaction for the draft, Pi/API/model integration of the draft, full Pi context, real-model cancellation, full FV-002, or complete section 23.2 acceptance. No PI status changes. See section 21.4. |
| RSN-001 through RSN-024 | 24 | Not assessed | — | — |
| RSN-025 through RSN-026 | 2 | In progress | 0140759; §21.4 warning check | Synthetic rendered interrupt controls preserve actionable warnings and suppress stale warnings. Verify the full operator flows and real inference cancellation. |
| TCH-001 through TCH-022 | 22 | Not assessed | — | — |
| INF-001 through INF-002 | 2 | Not assessed | — | — |
| INF-003 through INF-004 | 2 | In progress | 48a3c34; 2c3a57c | A per-operation capability evaluator exists. Verify live endpoint identity, enforcement and limitation display across supported operations. |
| INF-005 through INF-017 | 13 | Not assessed | — | — |
| TOOL-001 through TOOL-002 | 2 | Not assessed | — | — |
| TOOL-003 through TOOL-005 | 3 | In progress | dc3608e; a0689a0; b145540; historical tool evidence index at `36d9b75:pi-baobab/docs/TOOL-VERIFICATION-EVIDENCE.md` | Scoped approval decisions and durable receipts cover selected cases. Verify enforcement at actual execution boundaries, complete records and retention. |
| TOOL-006 through TOOL-009 | 4 | Not assessed | — | — |
| SCP-001 through SCP-002 | 2 | Not assessed | — | — |
| SCP-003 | 1 | In progress | 27b2405; 92d12a4; 20bd88f | Scope resolution and the persistent catalog cover selected identities and relationships. Verify all applicable associations and supported relationship rules in product flows. |
| SCP-004 | 1 | Not assessed | — | — |
| SCP-005 | 1 | In progress | 27b2405; 92d12a4; 20bd88f | Scope resolution and the persistent catalog cover selected identities and relationships. Verify all applicable associations and supported relationship rules in product flows. |
| SCP-006 | 1 | Not assessed | — | — |
| SCP-007 through SCP-008 | 2 | In progress | 27b2405; 92d12a4; 20bd88f | Scope resolution and the persistent catalog cover selected identities and relationships. Verify all applicable associations and supported relationship rules in product flows. |
| SCP-009 through SCP-014 | 6 | Not assessed | — | — |
| SCP-015 | 1 | In progress | 7188073; 84db86d; 8f13aea | Scoped access and verifier primitives cover selected decisions. Complete and verify authenticated production wiring and enforcement across all protected operations. |
| SCP-016 | 1 | Not assessed | — | — |
| SCP-017 through SCP-018 | 2 | In progress | 7188073; 84db86d; 8f13aea | Scoped access and verifier primitives cover selected decisions. Complete and verify authenticated production wiring and enforcement across all protected operations. |
| SCP-019 through SCP-042 | 24 | Not assessed | — | — |
| FDB-001 through FDB-011 | 11 | Not assessed | — | — |
| DAT-001 through DAT-009 | 9 | Not assessed | — | — |
| DAT-010 through DAT-011 | 2 | In progress | df3d29e; 900d204; DatasetDigestCheck.ts | Canonical release and split identities passed synthetic checks. Verify approved dataset persistence, source and transform provenance, and authorized lifecycle. |
| DAT-012 through DAT-030 | 19 | Not assessed | — | — |
| TRN-001 through TRN-011 | 11 | Not assessed | — | — |
| TRN-012 | 1 | In progress | d8945e1 | The configuration preflight covers selected inputs. Verify full validation on supported training paths. |
| TRN-013 through TRN-021 | 9 | Not assessed | — | — |
| TRN-022 | 1 | In progress | 67bd15a; 1f17727 | Synthetic job and transport checks cover selected authorization, cancellation and recovery boundaries. Verify durable attempts with a real worker. |
| TRN-023 | 1 | Not assessed | — | — |
| TRN-024 through TRN-025 | 2 | In progress | 67bd15a; 1f17727 | Synthetic job and transport checks cover selected authorization, cancellation and recovery boundaries. Verify durable attempts with a real worker. |
| TRN-026 through TRN-030 | 5 | Not assessed | — | — |
| TRN-031 | 1 | In progress | `C:\Users\Akash\.codex\evidence\AGENT_preflight-summary.txt`; `C:\Users\Akash\.codex\tasks\pi-baobab-local-preflight.md` | Unsloth 2026.11.12 and its Python environment are identified. The installer manifest reports `pip_check_ok=false` with a click/data-designer issue. Training methods and model formats remain unverified. |
| TRN-032 | 1 | In progress | `C:\Users\Akash\.codex\evidence\AGENT_preflight-summary.txt`; `C:\Users\Akash\.codex\evidence\AGENT_gemma2b-integrity-corrected.csv`; `C:\Users\Akash\.codex\evidence\AGENT_gemma-2b-f16.gguf`; `C:\Users\Akash\.codex\evidence\AGENT_pi-baobab-gemma2b-smoke-20261126-r4_status.json`; `C:\Users\Akash\.codex\tasks\pi-baobab-local-preflight.md` | Nine HF files at the pinned snapshot passed cache integrity checks. A separate F16 GGUF conversion output exists and passed one llama.cpp load/list/raw-token smoke. No Unsloth model load, adapter conversion/load, training, or adapter export ran. Runtime parity and training compatibility remain unverified. The original GGUF has an unresolved digest mismatch and remains held. |
| EVL-001 | 1 | Not assessed | — | — |
| EVL-002 through EVL-004 | 3 | In progress | 723d70b; b6843fe; 8e8f15b; 1dbdef8 | Synthetic gate checks cover several baselines and criterion directions. Verify actual base, approved and candidate evaluations and the full criteria set. |
| EVL-005 through EVL-014 | 10 | Not assessed | — | — |
| EVL-015 | 1 | In progress | 0582215; 94feeed; 248bbba | Retained r4 serving files and descriptive metrics were checked. Verify comparable runs and full benchmark provenance, measurements and reporting. |
| EVL-016 through EVL-024 | 9 | Not assessed | — | — |
| EVL-025 | 1 | In progress | 0582215; 94feeed; 248bbba | Retained r4 serving files and descriptive metrics were checked. Verify comparable runs and full benchmark provenance, measurements and reporting. |
| EVL-026 through EVL-027 | 2 | Not assessed | — | — |
| ADP-001 through ADP-006 | 6 | Not assessed | — | — |
| ADP-007 | 1 | In progress | ca16e7d | Synthetic selection conflict checks cover part of the scope-policy boundary. Verify selection through the authoritative runtime path. |
| ADP-008 through ADP-013 | 6 | Not assessed | — | — |
| ADP-014 | 1 | In progress | 58e995e; c1cd903 | Adapter integrity and bounded byte-view cases passed synthetic checks. Verify enforcement before activation. |
| ADP-015 through ADP-018 | 4 | Not assessed | — | — |
| LRN-001 through LRN-019 | 19 | Not assessed | — | — |
| UI-001 through UI-011 | 11 | Not assessed | — | — |
| UI-012 | 1 | In progress | 0140759; §21.4 warning check | Synthetic rendered interrupt controls preserve actionable warnings and suppress stale warnings. Verify the full operator flows and real inference cancellation. |
| UI-013 through UI-019 | 7 | Not assessed | — | — |
| PER-001 through PER-005 | 5 | Not assessed | — | — |
| PER-006 | 1 | In progress | 38e2e7d; 7ed316e | Selected migration and import failure paths preserve data. Verify remaining supported migrations and failure boundaries. |
| PER-007 through PER-008 | 2 | In progress | fbaa21b; §21.4 synthetic restore record | The isolated fixture consumes a synthetic database/blob backup with manifest checks. Verify coherent backup creation and recovery on supported paths. |
| PER-009 through PER-010 | 2 | Not assessed | — | — |
| PER-011 | 1 | In progress | 8b7eb04; fbaa21b | Metadata and synthetic restore checks cover selected invalid or incomplete records. Verify production filesystem and catalog integrity boundaries. |
| PER-012 | 1 | In progress | b9502c9; 8b7eb04 | Scope catalog competing writes and sealed-catalog CAS have bounded checks. Verify other persisted record writers. |
| SEC-001 through SEC-003 | 3 | Not assessed | — | — |
| SEC-004 | 1 | In progress | 7188073; 84db86d; 8f13aea | Scoped access and verifier primitives cover selected decisions. Complete and verify authenticated production wiring and enforcement across all protected operations. |
| SEC-005 through SEC-007 | 3 | Not assessed | — | — |
| SEC-008 through SEC-009 | 2 | In progress | 15c74da; 89a788f; 0bf3aea; 5125286; 6ff427d | Isolated audit writers and selected transaction paths have evidence. Verify route binding, restricted audit reads and authorized retention. |
| SEC-010 through SEC-019 | 10 | Not assessed | — | — |
| PRF-001 through PRF-012 | 12 | Not assessed | — | — |
| PRF-013 | 1 | In progress | 0582215; 94feeed; 248bbba | Retained r4 serving files and descriptive metrics were checked. Verify comparable runs and full benchmark provenance, measurements and reporting. |
| REL-001 through REL-002 | 2 | Not assessed | — | — |
| REL-003 | 1 | In progress | 22dc9c3; 5b0d257; 53d9282 | Synthetic reconnect checks cover retry caps, abort and accepted snapshots. Verify browser reconnect and broader fault behavior. |
| REL-004 | 1 | Not assessed | — | — |
| REL-005 through REL-006 | 2 | In progress | 1ca1614; 8f4c900; 0140759 | Bounded candidate-error and warning checks exist. Verify authorized retained-output resolution and broader failures. |
| REL-007 | 1 | Not assessed | — | — |
| REL-008 | 1 | In progress | 22dc9c3; 5b0d257; 53d9282 | Synthetic reconnect checks cover retry caps, abort and accepted snapshots. Verify browser reconnect and broader fault behavior. |
| REL-009 | 1 | Not assessed | — | — |
| DOC-001 through DOC-016 | 16 | Not assessed | — | — |
| DOC-017 | 1 | In progress | §21.1–21.4 and this reconciliation | The tracker is reconciled for the evidence reviewed here. Continue updating it as new evidence and verification decisions arrive. |
| TST-001 through TST-004 | 4 | Not assessed | — | — |
| TST-005 | 1 | In progress | §21.4 execution records; historical tool evidence index at `36d9b75:pi-baobab/docs/TOOL-VERIFICATION-EVIDENCE.md` | Selected records distinguish executed, partial, synthetic and unexecuted evidence. Finish evidence coverage and close the recorded gaps. |
| TST-006 | 1 | Not assessed | — | — |
| TST-007 through TST-009 | 3 | In progress | §21.4 execution records; historical tool evidence index at `36d9b75:pi-baobab/docs/TOOL-VERIFICATION-EVIDENCE.md` | Selected records distinguish executed, partial, synthetic and unexecuted evidence. Finish evidence coverage and close the recorded gaps. |
| TST-010 through TST-039 | 30 | Not assessed | — | — |
| MNT-001 through MNT-012 | 12 | Not assessed | — | — |

### Tracker maintenance

The project shall keep this tracker in the SRS as the authoritative record of requirement completion. Apply DOC-017.

- Assess existing work before assigning implementation status.
- Split a row when the status, evidence, or remaining work differs between its requirements.
- Use the applicable verification methods in section 19. A successful inspection may establish completion of a documentation or architecture requirement.
- Record a reference to actual verification evidence before assigning Verified complete status.
- Record the blocker or authorized deferral for each Blocked or Deferred requirement.
- Keep failed, partial, simulated-only, or unexecuted verification out of the verified complete count unless the applicable verification method supplies sufficient evidence for the full requirement.
- Update the overall status, all counts, completion percentage, and update date from the tracker rows.
- Check that each current requirement identifier occurs once in the tracker. Check that all status counts add up to the total requirement count.
- Include new requirement identifiers when the SRS changes. Do not silently remove requirements to increase the completion percentage.

The project shall preserve the functional verification strategy in section 19. Tracker maintenance does not require a separate test for each requirement.

Planning trace (2026-12-03): use the [parallel task dependency board](C:/Users/Akash/.traycer/epics/0887bc7c-c427-4510-a2c6-c04aa784edb2/artifacts/srs-parallel-work-plan/task-dependencies.html) and [task register](C:/Users/Akash/.traycer/epics/0887bc7c-c427-4510-a2c6-c04aa784edb2/artifacts/srs-parallel-work-plan/tasks.json) for the 162 execution tasks. Each task links to its parent requirements and scope. Integration tasks consume the named upstream outputs and record applicable §21.4 evidence before a tracker decision. Ticket decomposition leaves the SRS denominator and verification dispositions unchanged.

## 21.3 Requirements verification matrix

The project shall maintain a detailed verification matrix during implementation.

The following table defines the initial verification groups.

| Requirement group | Primary verification |
|---|---|
| ARC | Architecture inspection, FV-001 through FV-003, FV-023, FV-042, FV-049, FV-050 |
| PI | FV-001 through FV-003, FV-005, FV-012, FV-034 |
| RSN | FV-004 through FV-011, FV-013, FV-043 through FV-045 |
| TCH | FV-043 through FV-048, interface and policy inspection |
| INF | FV-004, FV-008 through FV-011, FV-033, FV-040, FV-041, FV-049 |
| TOOL | FV-005, FV-012, FV-044, FV-045, execution evidence inspection |
| SCP | FV-015 through FV-022, FV-039, FV-044, FV-046, FV-047 |
| FDB | FV-013, FV-014, FV-046 |
| DAT | FV-014, FV-017 through FV-019, FV-037, FV-046, data inspection |
| TRN | FV-020, FV-023 through FV-028, FV-031, FV-047 through FV-049 |
| EVL | FV-025, FV-026, FV-028, FV-047, FV-048, FV-050, FV-051, evaluation evidence inspection |
| ADP | FV-021, FV-022, FV-029, FV-030, FV-039, FV-047 through FV-049, FV-051 |
| LRN | FV-025, FV-026, FV-032, FV-047, FV-048, FV-050, FV-051 |
| UI | Applicable functional workflow tests |
| PER | FV-034 through FV-036, FV-039 |
| SEC | FV-012, FV-017 through FV-019, FV-037, FV-038, FV-044 through FV-046 |
| PRF | FV-033, FV-040, FV-041, FV-050 |
| REL | FV-010, FV-027, FV-031, FV-033, FV-034 |
| DOC | FV-042, documentation inspection |
| TST | Verification plan inspection, FV-049 through FV-051, and actual execution records |
| MNT | Source, documentation, and verification evidence inspection |

Each verification record shall contain:

- Requirement identifiers.
- Verification scenario.
- Required initial conditions.
- Expected result.
- Actual result.
- Execution environment.
- Verification status.
- Evidence location.
- Applicable limitations.

## 21.4 Verification execution records

Synthetic dataset fallback grouping: the DatasetVersion producer rejects a train/evaluation pair with the same fallback source identity as `group-crosses-splits`, without a descriptor; changing only the evaluation source identity produces a ready projection. The direct fixture passed 45 assertions with all six verification phases at zero. This checks supplied grouping inputs only; it does not establish actual source ancestry, rights, persisted membership, or training.

Candidate partial-failure replay evidence (supporting only; no requirement promotion): the direct store fixture passed at commit `5560fb686bc666bd64e1ccf5a19753721f61867b`. It called the actual `usePiSessionStore` with synthetic events and asserted pending sequence 0, streaming sequence 1 with a known delta, terminal error sequence 2 with no delta, and a matching same-sequence terminal replay. The test verified exact accumulated text, terminal/set state, error code, sequence, and rejection of same-sequence non-replay and mismatched-state replay. Fixture `pi-baobab/functional-tests/CandidateTerminalReplayStoreCheck.ts` SHA-256 `EF90C6B9403D38BCE0D34963DB6154606BB9313E00A059D717BF830C28A7783A`; store `src/store/usePiSessionStore.ts` SHA-256 `A5C3DECDAE202686D4C9DB86D84B3ACA5EBB887F54D298B39173FBF5EFCD24B7`. Result `C:\Users\Akash\.codex\evidence\AGENT_baobab-candidate-terminal-replay-store-check-r1\result.json` SHA-256 `CA03547431682AF8A41AF326377AE18935C62F3C227AD8407EA5B01BFFDBAF80`. This is direct synthetic store evidence; it is not browser or SSE transport evidence.

The separate runner result `C:\Users\Akash\.codex\evidence\AGENT_pi-candidate-11339ec3e45745df87afc90222fa540b\result.json` SHA-256 `80E74807D4A77DC5D9B87D3298B7DF84774FEAECECF46A9146B80BB35522CB5A` records one synthetic partial-output failure through actual Pi RPC/extension handling and loopback API SSE delivery: pending sequence 0, streaming sequence 1, error sequence 2 without an added delta, followed by an error replay at sequence 2. `Test-SyntheticPartialOutputProviderFailure` asserted the exact `partial-A` text on that fresh SSE replay. The provider fixture reported one delta followed by provider error; no model or live provider ran. This runner's text assertion is separate from the direct store check's accumulated-text/state assertion; the two layers retain distinct boundaries and neither establishes a live provider/model failure or requirement completion.

Rendered partial-output follow-up (supporting evidence only; no requirement promotion): at product commit `de4da8e634c73a4f9658a3072c1f863167c3d055`, the standalone browser fixture rendered the actual `PiSessionPanel` and actual store, supplied one synthetic snapshot and pending→streaming `partial-A`→`provider_error` terminal event, and passed. The rendered Branch 1 card showed terminal state `error`, retained exact `partial-A` text, and displayed the fixed provider-error alert. The strict no-emit app-config check included `src` and this exact TSX fixture and exited 0 with empty diagnostics (`skipLibCheck` retained); the offline pinned Vite 6.4.6 bundle also exited 0. The isolated browser session and persistent loopback shell were closed, port 5191 had zero listeners, and the owned static output directory was removed. Receipt `C:\Users\Akash\.codex\evidence\AGENT_baobab-partial-error-panel-rendered-r1\result.json` SHA-256 `64E31A199FFC4911C5072D99359F52AE58E14AEF0B8448E57129D66B17BCB395`; fixture `partial-error-panel-check.tsx` SHA-256 `185775DB7CDDF06B3ED9045F1C73722D853AFD0646FD92A5640343735DA4F75F`; panel SHA-256 `731F0B7262D43CFBD189A633FBFCE66C62644669EBA15D7D406D085239C1B6F4`. This is rendered panel evidence with synthetic fetch/SSE only; no live API, Pi session, provider, model, or external traffic was used. It supplements but does not replace the direct-store and loopback runner records above; no requirement status changes.

Rendered terminal-control follow-up (synthetic supporting evidence; no requirement promotion): a fresh isolated R2 copy of the standalone partial-error panel fixture confirmed that after Branch 1 reached terminal `error`, the same card retained exact `partial-A` text and the fixed provider-error alert while the `Cancel branch 1`, `Focus Branch 1 for review`, `Reject Branch 1`, and `Edit a copy of Branch 1` controls were absent. The copied fixture left the published R1 and product sources unchanged. Strict app-config no-emit typecheck exited 0; the offline Vite 6.4.6 bundle and isolated browser check passed. The browser session/server shell closed, port 5191 was clear, and the owned output was removed. Receipt `C:\Users\Akash\.codex\evidence\AGENT_baobab-partial-error-panel-rendered-r2\result.json` SHA-256 `EA42EF11AB50C188A55ED322C33E4DA4C8D0E5A9E63E4AB2E652C595E1547452`. This adds no completed-state control claim and does not establish live API, Pi, provider, or model behavior; requirement status remains unchanged.

Conversation import rollback and shape checks (supporting synthetic evidence only; no requirement promotion): two isolated-browser fixtures used the actual Dexie singleton and Zustand import action with synthetic rows. The rollback fixture ran against recovery-lane `src/store/useTreeStore.ts` SHA-256 `FF642333DC90DB3EE227E628B402A1EBE789323A4265EE6C2905022B9FBD8F5F`; the shape fixture ran against `src/store/useTreeStore.ts` SHA-256 `F498EF84D2464B281F94CA05AA890B2830487882B45E039B2640AFCA085E6CB0`. Both used `src/db/database.ts` SHA-256 `345BDE845CEF45DEFEC4DCE705DDD739BD4EF53B66C2551D90BD6B091E9985D6`. The rollback fixture injected a synchronous node-creation failure after observing the conversation create in the same transaction; it verified the rejected import left sentinel rows and the identical store state intact, then removed the hook and verified a successful remapped import. The shape fixture verified that top-level arrays, null/array nodes, array conversations, and blank conversation IDs reject without changing sentinel rows or store state, while valid `nodes: {}` imports and persists a remapped conversation and generated root. Both strict app+fixture no-emit typechecks exited 0, and both pinned offline Vite 6.4.6 bundles and isolated browser checks passed; each fixture deleted and verified absence of its own temporary IndexedDB database. Results: rollback `C:\Users\Akash\.codex\evidence\AGENT_baobab-import-rollback-fixture-r1\result.json` SHA-256 `4FB991436B102ABB6F45B53DD2D8FB5BD1FA1CF17A2822E73A2B8FC74E294DA4`; shape `C:\Users\Akash\.codex\evidence\AGENT_baobab-import-shape-fixture-r1\result.json` SHA-256 `B614EA11CCEE8409AE0CEC9A6EF5D785C8D88C5001F8370933F234EFA8A43157`. Fixture pins: rollback TSX `B6098E3179833DDD4ED36705116B0132132600CCB6ADA12F291B0019A24F58C7`; shape TSX `C5DBA4DDBB64CADD06F5C917729DC3FB878313AABC35DDCC60EA1F8D964DB3CA`. Two earlier typecheck invocations failed on a missing external fixture mount and a mismatched fixture entry export; the corrected source/command passed. These checks used only synthetic IndexedDB data and do not establish production database migration or user data behavior. Requirement statuses remain unchanged.

R24-r2 execution evidence: safe outcome C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-review-20261127-r1\AGENT_multibranch-pairing-outcome-r24-r2.json SHA-256 6929F141D8AE8210B9C8332E757A5B7ADD72AFA7912F5C161EE3A1C36422E65E; driver result C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-panel-fa004b94805d4ef08c4d8ebd315a6251\driver-result.json SHA-256 DDE6B584FA750403CDA1AC8D46C8B7439166042D223DA58A8EE947D9A0E57FDE. R24 used an atomic source transport after the earlier two-call REPL state-loss interruption; that interruption had no product runtime and remains separately recorded. No model, build, pull, production change, or requirement-count promotion followed.

| Verification | Initial conditions and expected result | Actual result | Environment and evidence | Coverage and limits |
|---|---|---|---|---|
| TypeScript build (ARC-003) | Use the reviewed source in the isolated Compose project. The API and app TypeScript builds shall exit zero. | API npm run build exited 0. App npm run build exited 0; Vite built 2,500 modules. The first typecheck exposed three compiler findings. The approved fixes resolved them. | Docker project baobab-pi-23-2-build-agent-20261126; API log/exit: C:\Users\Akash\.codex\evidence\AGENT_baobab-23-2-build-20261126\api-typecheck-build-rerun-after-engine-restart.log and api-typecheck-build-rerun-after-engine-restart.exit.txt; app log/exit: app-typecheck-build.log and app-typecheck-build.exit.txt in the same directory. | Pass for ARC-003. It does not verify runtime behavior. Existing API engine/audit warnings and Vite chunk warnings remain. |
| Candidate source typecheck (PI-002 through PI-011; not acceptance) | Typecheck the Pi extension against installed Pi 1.6.1 declarations with the existing compiler. Use no-pull, no-network, and read-only mounts. | The full declaration check exited 2 with errors in installed dependency declarations. The approved strict source-only check used /app/node_modules/.bin/tsc with --resolveJsonModule and --skipLibCheck and exited 0. One launcher invocation exited before container creation because the Docker Linux engine pipe was unavailable; one later launch used a missing compiler path and exited 1 before source diagnostics. | API build log/exit is in section 21.4. Full declaration log/exit: C:\Users\Akash\.codex\evidence\AGENT_baobab-23-2-build-20261126\pi-declaration-typecheck.log and pi-declaration-typecheck.exit.txt. Source-only pass exit and compiler/image/cleanup records: C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\pi-extension-source-typecheck-r15.exit.txt, typecheck-image-used.txt, typecheck-container-after-r15.txt, and typecheck-process-after-r15.csv. | The strict source-only check passed against exported Pi contracts. The full dependency declaration set still fails. This check does not establish clean dependency declarations. |
| Runner evidence-writer check (supporting only) | Exercise result-list serialization, redaction, writer-failure capture, and continued cleanup with synthetic data. | All four assertions passed. The temporary check directory was removed. No Pi, API, model, or application runtime ran. | Check source SHA-256 `D7F2F17BC1B75E1761F09EC7B61D00F544F1E2A652C9E9D810F73B5F3ACBD0AE`; output `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\writer-cleanup-check.log`; exit, source, and process records are in that evidence directory. | This check verifies only runner evidence handling. It does not verify the Baobab product or candidate behavior. |
| Loopback fixture preflight (supporting only) | Compile the embedded synthetic streaming fixture. Check a bounded successful response, an early client abort, invalid and over-limit requests, and fixture cleanup. | The first attempt passed normal three-delta completion but failed to observe a client abort. Its result did not save the stream counters. The second attempt passed normal completion, early abort before natural completion, malformed and over-limit request rejection, and fixture cleanup. Its counters recorded one request/one completion for normal streaming and one request/one abort for cancellation. No fixture failure occurred. All three listeners and workers closed. No process deltas occurred. | First result: `C:\Users\Akash\.codex\evidence\AGENT_fixture-preflight-ea53d64548d6416380155e8037eee0cd\result.json`. Second result: `C:\Users\Akash\.codex\evidence\AGENT_fixture-preflight-c1d47db2ab6a4671b69b18a97ed51c15\result.json`; source, invocation, and process records are in `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126`. | This fixture-only evidence verifies only its local HTTP stream and cleanup behavior. It does not verify llama.cpp cancellation, candidate product behavior, or model behavior. |
| Pi provider registry ownership (PI-002 through PI-011; partial) | Inspect installed Pi 1.6.1 public registry methods and runtime refresh behavior. | `registerProvider` stores an effective extension config and schedules an offline refresh. Refresh rebuilds the composed provider object. `getRegisteredProviderConfig` returns the stored config object. Re-registration creates a new config object; unregister removes it. The extension now compares this stable config identity before cleanup and still checks `run.keepProvider` and the selected model. | Installed source and declarations: `C:\Users\Akash\node_modules\@earendil-works\pi-coding-agent\dist\core\model-runtime.js`, `model-runtime.d.ts`, `model-registry.js`, and `model-registry.d.ts`. | The installed API/source review and candidate attempt 3 support this limited ownership path. Attempt 3 observed config identity through refresh and replacement, then observed that terminal cleanup removed the candidate provider. User-selected provider preservation remains unverified. PI acceptance remains unverified. |
| Candidate runner attempt 1 (PI-002 through PI-011; no acceptance) | Run one bounded Pi candidate attempt with the approved F16 model, generic template, CPU-only llama-server, one slot, 512 context, and at most 32 output tokens. | The runner failed in its `finally` block while calling `WriteAllText` with five arguments. It produced no `result.txt` or `PASS` record. The llama-server log shows the model loaded and one task used 47 prompt-evaluation tokens and 1 output token. The API log shows the rate-limited start/fallback and later candidate-event requests. It does not record their bodies or assertion results. No browser client-heartbeat request appears. At about 90 seconds, the Pi bridge heartbeat returned 410 and the SSE stream closed. The runner did not wait for Pi cleanup after terminal events. | Runner invocation and Compose logs: `C:\Users\Akash\.codex\evidence\AGENT_baobab-23-2-build-20261126\candidate-runner-invocation.log`, `api-after-candidate-attempt.log`, `app-after-candidate-attempt.log`; server log and process-before inventory in `C:\Users\Akash\.codex\evidence\AGENT_pi-candidate-1caa3725932e4f0aa888a7f6e38cca1f`; cleanup record `C:\Users\Akash\.codex\evidence\AGENT_pi-candidate-1caa3725932e4f0aa888a7f6e38cca1f\manual-cleanup-and-outcome.txt`. Failed synthetic fixture remains under the task temp root. | No scripted assertion is accepted as passed. Manual cleanup stopped baseline-absent PID 35896 after its command line matched this run's evidence directory. PID 35896 and port 9931 are absent. No Pi, llama-server, or runner process remains. Compose containers and network were removed. |
| Candidate runner attempt 2 (PI-002 through PI-011; no acceptance) | Run one follow-up attempt with the reviewed lease renewal and Pi completion barrier. Use the approved F16 model, generic template, CPU-only llama-server, one slot, 512 context, and at most 32 output tokens. | The runner exited `FAIL` in phase `browser-cancellation` with `Pi candidate stream did not produce an event before its deadline.` Its preceding generation-gap scenario returned before the runner entered this phase. The llama-server log records one task with 47 prompt-evaluation tokens and 1 output token. The result does not retain per-candidate events. No cancellation assertion was accepted, and the missing later event has no established cause. Cleanup recorded zero failures. | Result and process evidence: `C:\Users\Akash\.codex\evidence\AGENT_pi-candidate-6ba371685be44297a86bcd9dc9352dfb\result.json`, `process-before.csv`, `process-after.csv`, `llama-server.log`; host wrapper output and inventory: `C:\Users\Akash\.codex\evidence\AGENT_baobab-23-2-run-20261126\runner-host-result.json`, `runner-host-process-before.csv`, `runner-host-process-after.csv`; API/app logs `api-after-runner-failure.log`, `app-after-runner-failure.log`. | No complete candidate requirement is accepted as passed. Owned PIDs 11068, 10352, 13108, 34896, and 2804 are absent. The llama listener and Compose containers/network are absent. Ports 3001, 5173, and 9931 are closed. The failed synthetic fixture remains. The isolated DATA_DIR was removed. Full FV-002 and candidate acceptance remain unverified. |
| Candidate runner attempt 3 (PI-002 through PI-011; no acceptance) | Run the reviewed Pi candidate runner once with the approved F16 model, generic template, CPU-only llama-server, one slot, 512 context, and at most 32 output tokens. Use fresh loopback-only API/app data. | The runner exited `FAIL` in `generation-replay-and-rate-limits`. A synthetic cancellation-limit prefill expected HTTP 204 and received 429. Before failure, provider refresh ownership passed. The F16 generation-gap scenario completed generation 2. The llama-server recorded 47 prompt-evaluation tokens and 1 output token. Synthetic browser and Pi cancellation scenarios reached `cancelled`; the runner recorded an abort event for each fixture. Endpoint rejection cases for generations 5 through 8 reached error states. The provider-collision and remaining rate-limit cases did not run. | Runner result and safe metadata: `C:\Users\Akash\.codex\evidence\AGENT_pi-candidate-737b2d90fd8343c1b7c03145f842c650\result.json` and `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\candidate-run-safe-summary.json`; llama and Pi logs and process inventories are in the same run directory. API/app logs, outer process inventories, and isolated Compose evidence are in `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126`. | No complete candidate requirement is accepted as passed. Cleanup failures in the runner result are zero. All runner-owned PIDs and the llama listener are absent. Fresh Compose containers, network, temporary data, and ports 3001, 5173, and 9931 were removed. The host wrapper recorded two unrelated OS/Waterfox process additions and did not stop them. Real llama.cpp cancellation and full FV-002 remain unverified. |
| Candidate runner attempt 4 (partial; overall FAIL; no acceptance) | Run the reviewed full `PiCandidateBoundary.ps1` runner once with the approved F16 model, generic template, CPU-only llama-server, one slot, context 512, and at most 32 requested output tokens. Use the pinned existing API image, current server-source bind, loopback API-only Compose project, and temporary data. | API setup and source/image/mount checks passed. Provider refresh ownership, the `status-ack-monotonic` probe, synthetic Pi pairing, and failed-start generation recovery passed. The actual F16 run produced one completed candidate. The llama-server log records 47 prompt-evaluation tokens and 1 generated token. The runner failed in `synthetic-branch-cancel-sibling-completion` with `Branch 2 returned no candidate text.` The test read `text` from the live terminal SSE event, which does not carry cumulative branch text. Safe event metadata records 32 Branch 2 streaming sequences (2 through 33) and terminal sequence 34. Branch 1 reached cancelled. The text check is invalid because a live terminal event omits cumulative text. The run does not establish empty product output. The fixture abort assertion and later full-runner scenarios did not run. | Inner result, process inventories, Pi stderr, and llama-server log: `C:\Users\Akash\.codex\evidence\AGENT_pi-candidate-9255ad8177344a0d9c1a7eadefcd6fd3`. Outer result, API log, Compose config/up/down records, image identity, and process inventories: `C:\Users\Akash\.codex\evidence\AGENT_baobab-full-candidate-f16d137f7c9542c0b4adbd3561e972a9`. The runner hash was `A443ECB2328582DCD769256C8A6A309BFC8AD9D3E8A28C29E897D60D5B982EB7`; the wrapper hash was `A00AF514F9DCF74F55060B71C6DE7F762CF9B8964A12581EE42BCAFD14590C77`. | Inner and outer runs exited 1 without timeout. Both cleanup-failure lists were empty. The API-only project resources and temporary root were removed. Five pre-existing containers were unchanged. Ports 3001, 5173, and 9931 were closed. All five runner-owned PIDs were absent. Nine other or unknown process additions were left untouched. No requirement status changed. |
| Runner text assertion correction and SyntheticStreamingOnly mode (source; run below) | Accumulate Branch 2 text from live streaming deltas, not a live terminal event. Require each raw `branchSequence` to equal the previous value plus one, starting at the queued event. Keep set/branch identity, terminal-state, fixture-abort, and no-extra-provider-request assertions. The focused mode covers the remaining synthetic scenarios without F16, model server, or the ControlsOnly matrix. | The runner buffers sibling events while Branch 1 is cancelled, then collects Branch 2 deltas and verifies contiguous raw `branchSequence` values before checking nonempty output. Other terminal-text checks use replay payloads; expiry and source invalidation require replay. The mode skips F16/model, provider-refresh/status-race probes, and ControlsOnly. It uses a fresh pair and generations 1–9 for branch cancel, branch failure, timeouts, whole-set stop, endpoint/redirect rejection, and disable. A bounded no-model run passed these selected API/Pi/fixture checks; see the next row. | Runner `pi-baobab/functional-tests/PiCandidateBoundary.ps1` SHA-256 `687907C2176A75930FFAB7F0E516421C8FFB588BA616522D99508994E9FE4953`, parser errors 0; raw-schema static check passed. Focused hunk `C:/Users/Akash/.codex/evidence/AGENT_baobab-full-runner-orchestration-review-20261127-r1/AGENT_runner-raw-branchSequence-fix.diff`, SHA-256 `0F92AB2E1D7FBC0EE73FA5E7427F4BCE41AEB571417661A6AB5C914EFDEF7B84`. Wrapper `C:/Users/Akash/.codex/evidence/AGENT_baobab-full-runner-orchestration-review-20261127-r1/AGENT_synthetic-streaming-driver-r1.ps1`, SHA-256 `C8A7711C3C03D79FE93D94DE098BAA921140C50A7C0510316372F5A71907D64E`; wrapper diff SHA-256 `A3AA6449FCDEF0CB0E43D6A78F343A80A2D8A463DB79330A24BC24E131CEA587`; parser errors 0. | The source and focused mode have only the bounded synthetic evidence in the next row. Full FV-002, model behavior, real llama.cpp cancellation, full context, multi-branch browser UI, and complete PI-002 through PI-011 clauses remain unverified. Requirement counts did not change. |
| SyntheticStreamingOnly attempt 1 (PASS; no model; no requirement promotion) | Run the reviewed mode once with fresh API-only Compose data, the current server source bind, the existing API image, actual Pi 1.6.1, and the loopback fixture. Check branch cancel/sibling completion, branch failure/sibling completion, branch and set timeouts, whole-set stop, unavailable endpoint, discovery/template/provider redirect rejection, disable cancellation, and final revoke. | The runner and wrapper passed without timeout. Generation 1 cancelled Branch 1 and completed Branch 2. Branch 2 emitted 32 deltas (sequences 2–33) and completed at sequence 34. The fixture recorded one abort and one natural completion. The rejected second command opened no extra provider request. Generation 2 exercised a first-branch provider failure followed by sibling completion. Generation 3 produced distinct branch and set timeout errors and two fixture-observed aborts. Generation 4 stopped the set, cancelled its queued branch, and opened no second provider stream. Generations 5–8 covered unavailable endpoint and discovery, template, and provider redirect rejection. Generation 9 disabled an active set, aborted its request, and kept the queued branch from starting. Final revoke succeeded and the revoked snapshot was denied. No model server, F16, inference, app service, or browser ran. | Outer result `C:/Users/Akash/.codex/evidence/AGENT_baobab-synthetic-streaming-faae0b7f3cb240879c84484b4d4d567a/result.json`, SHA-256 `33AFADB882D3B6DC225843A0D94D40465148E31B699D8DE6DE768290BFC96AAA`. Inner result `C:/Users/Akash/.codex/evidence/AGENT_pi-candidate-2433b91192d84dfcacfcbe8a2b4ee308/result.json`, SHA-256 `E53D4C9496E59C73B1E530A2F256A7130C119EA43991CFA53582D1528F122C72`; pre-cleanup SHA-256 `E8B4B02B4AEB2CFEAE1A33B7E0E5AA4744826C3F4A06E0175A6B7DAD8818852E`. Runner SHA-256 `687907C2176A75930FFAB7F0E516421C8FFB588BA616522D99508994E9FE4953`; wrapper SHA-256 `C8A7711C3C03D79FE93D94DE098BAA921140C50A7C0510316372F5A71907D64E`. Project `baobab-pi-synthetic-streaming-faae0b7f3c` used API image `baobab-pi-23-2-build-agent-20261126-api:latest`, image ID `sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2`; no build or pull occurred. | Both results passed with zero cleanup failures. Five pre-existing containers matched before and after. No project container, network, or volume remains. All four runner-owned PIDs are absent; ports 3001, 5173, and 9931 are closed; both temporary roots are removed. Five other or unknown process additions were recorded and left untouched. This is synthetic API/Pi/fixture evidence only. It does not verify multi-branch browser UI, F16/model behavior, real llama.cpp cancellation, full context, or complete PI-002 through PI-011 clauses. Requirement statuses and counts did not change. |
| Multi-branch product-panel and store-check package r1 (source provenance; results below) | Prepare an actual two-set Pi `--branches 2` UI flow plus a separate synthetic store check. Use product Cancel branch 1, Stop all candidates, and Revoke controls. | The source plan caps the browser work at 240 seconds plus five-second shutdown reserve, uses 13.5-second candidate cells under a 15-second fixture abort bound, and keeps the driver limit at 12 minutes. The store callback includes independent branch-error/sibling-completion and expiry-replay checks plus set-wide active-error/queued-sibling terminal ordering and stale queued replay rejection. | Baselines: helper r3 `62AD586542AE931925F1C37B2937F8C8A0D933C94BD858FA614D7FEA66AA30BE`; driver r1 `79A5FE171E98114327E87D4FE2262DBD43D5C209754FD83DF87F1DBB01BA2603`; steps r10 `9A5FBBCC9A8CC83F24E19387F7FDEC4578CA91E533BB678D698973F669058C79`. Current sources in `C:/Users/Akash/.codex/evidence/AGENT_product-multibranch-review-20261127-r1/`: helper r4 `E423B29E80B09F65FF5E01F94640958C70FC42122C4EAB1724403AEE3202BDAA`, driver r2 `38770196043C6CD421C6CCB5661F8E0E2A0242A6C57021FFAAA13CE68E3F7689`, steps r11 `A34C5A6D79279C098475EB58DC494CBAF0C94E7414B08F606348A1505F425B28`, store callback r1 `09DDFB3496BBFC4729426A91F9114B47150D686C22F758AC29771D3F995594DD`; manifest SHA-256 `BA650C6DED79DF60F64393628CAB6FD76F7F4CEACEA9F15524CAF81557033AAC`. | PowerShell parsers report 0 errors; browser cells 1–9 and store callback pass syntax-only parsing. This source-provenance row does not accept UI behavior; see separate execution records below. No requirement promotion. |
| Multi-branch store-only synthetic check attempt 1 (PASS; supporting only) | Run the reviewed callback in a separate isolated app page with the Pi candidate panel unmounted. Inject only synthetic events into the existing store. | All returned booleans were true. Branch 1 remained `error` while Branch 2 completed; output-expired replay cleared both branch texts while retaining terminal states. The second synthetic set reproduced the set-wide failure order: Branch 1 `error` with set state `stopping` while Branch 2 was queued, then Branch 2 `cancelled` with set state `error`. A delayed queued replay did not restore Branch 2, without reconnect. `finally` cleared capability, pairing, snapshot, and candidate set. | Result `C:/Users/Akash/.codex/evidence/AGENT_product-multibranch-review-20261127-r1/store-check-result.json`, SHA-256 `064F13E1658C963F3FE4007C9B7DF96805D2C5AB09575949DFE4C16507306C55`; source SHA-256 `09DDFB3496BBFC4729426A91F9114B47150D686C22F758AC29771D3F995594DD`. | Direct synthetic store-state injection only. This is not wire-parser, network, or product UI evidence. The panel was unmounted in a separate isolated browser session. No requirement status changed. |
| Multi-branch product-panel attempt 1 (FAIL; partial observations; no UI acceptance) | Use helper r4, driver r2, and steps r11 with the existing pinned app/API images, fresh loopback data, actual Pi 1.6.1, and synthetic fixture. Exercise product branch Cancel, Stop all with a queued sibling, and Revoke. | Cells 1–5 passed: the browser observed zero pre-consent markers, actual code entry/consent, connected read-only state, and two snapshot markers. The helper recorded the accepted first two-branch start and Branch 1 `pending`/`streaming` with Branch 2 `queued`. The browser REPL then timed out at its 120-second tool limit during Cell 6 and returned no cell result or internal phase. The helper's safe counters at shutdown show 2 provider requests, 1 completion, 1 abort, 0 failures, and one candidate start. These counters do not prove which product UI action caused the abort, or establish visible cancellation/completion/retention assertions. No second set, Stop all, or Revoke UI assertion ran. | UI outcome record `C:/Users/Akash/.codex/evidence/AGENT_product-multibranch-review-20261127-r1/panel-attempt-outcome.json`, SHA-256 `72672D9168DE57E86372ADFE8CF039A75A7371D1097020B3A176B8DC631A4E71`; store result is recorded separately above. Driver result `C:/Users/Akash/.codex/evidence/AGENT_product-multibranch-panel-b84f0c810e5748f9a2006304dbee16a2/driver-result.json`, SHA-256 `9A6CF6363026A5E17C1D0104643C6CD9FB58C34D0E0EC936D7FABC2A9890036D`; helper result SHA-256 `F52EFFFED4E640ED5BA3E25C30F6375A99CFE0A51D4F874C06036C8FDECCDD9C`. Driver shell `20ffeefd-0252-4a09-8f1e-c813cc4fa5a9`, project `baobab-multibranch-panel-b84f0c810e`. | Helper shutdown returned HTTP 204; helper and Pi exited cleanly. Driver cleanup failures were zero. No project containers, networks, volumes, listeners, owned survivors, or temporary root remain; ports 3001, 5173, 64474, and 64473 are closed. Seven other/unknown process additions were recorded and not stopped. No UI acceptance or requirement promotion. |
| Multi-branch UI timeout diagnostic package r2 (source-only; unexecuted) | Preserve the r11 failure and add safe elapsed/UTC helper records immediately before and after actual Cancel, Stop all, and Revoke controls. Split candidate action cells from later terminal/retention reads. Use synchronous reads for only branch labels, states, and output-region counts; use an actual visible/enabled button click after exact match. Do not use `/candidate/settle` as a completion or cleanup barrier. | The previous browser cell cause remains unknown. R2 adds persisted markers for action start/return and wait stages. It retains the same 240-second work budget plus five-second shutdown reserve, 13.5-second candidate action cells, 15-second fixture abort deadline, three-provider-request cap, and 12 requested tokens per request. No assertion was removed or weakened. This source has not run. | Helper r5 SHA-256 `BD014F1CDB6BF0D8B9526DB2BBAA7A1B77FC1B9BDF612D883B4287272CC587D2`; diff `24F4DBE0EC9E566AFC4DC2F767F344F92518FC72DBE1937C9EAE1DB13AF4D6CC`. Driver r3 SHA-256 `D8565E502879BF27F41ED54321832D44ADB849F12BA87205C35188E965C96DBB`; diff `75ED3562FE8935683EA6AE51A61807410D82F691347332050FCE78C1A357B3F2`. Steps r12 SHA-256 `11C2A493193ABF0E66FE2B96DD1859ED754C147CC27CCFAAFBE3EEF505AFB195`; diff `192181ED450CA731A6A93A8BBBF6FAAB41800DE5590481099B90C769D5891D01`. Store callback unchanged at SHA-256 `09DDFB3496BBFC4729426A91F9114B47150D686C22F758AC29771D3F995594DD`. Package manifest `MANIFEST-r2.txt` SHA-256 `C9F66D42AAD85A76CBCBEDE232CDF9A8C292C594E0F99EB4152CC418B34D9B5B`. | Source-only. PowerShell and JavaScript parser results are recorded in the package manifest. No source test, C# fixture compile, service, helper, Pi, browser, build, pull, or model ran after the r11 failure. No requirement status or count changed. |
| Candidate controls-only attempt 1 (PI-002 through PI-011; no acceptance) | Run the reviewed controls-only mode with actual Pi 1.6.1, a fresh temporary API data directory, and no model server. Check cancellation limits, failed terminal tombstones, generation high-water replay, and provider collision cleanup. | The external driver exited `FAIL` before starting an API container. Docker could not connect to `npipe:////./pipe/dockerDesktopLinuxEngine`. The API image inspection therefore failed. No Pi process, API service, runner scenario, model server, or request ran. The driver removed its temporary root. No task-owned process, container, network, or port remained. Two other or unknown process additions were recorded; the driver did not stop them. | Driver: `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\AGENT_candidate-controls-driver-review.ps1`, SHA-256 `97EC1EAE26AD4F57F05835EA2617073898B5B7D8DEC3A89787D9B7507B36753B`. Result: `C:\Users\Akash\.codex\evidence\AGENT_candidate-controls-1667e13a504748cb800181538fff6544\result.json`; process records are in the same folder. | Environment setup failed before the controls-only runner began. No control scenario is verified. The previously accepted provider ownership evidence remains from full runner attempt 3. Counts and PI requirement statuses do not change. |
| Candidate controls-only attempt 2 (PI-002 through PI-011; partial, overall FAIL) | Run the reviewed controls-only mode with actual Pi 1.6.1, fresh loopback API data, and no model server. Exercise cancellation limits, failed tombstones, generation high-water replay, and candidate-provider collision cleanup. | Docker Desktop became ready within the approved 75-second window. The existing API image was used without build or pull. The runner paired a synthetic Pi session, completed the cancellation/replay routine, and completed the provider-collision routine. Safe events record generation 5 replay, a provider conflict warning, the conflicting provider present, and owner cleanup absent. The runner then failed in `final-revoke` with an operation-cancelled exception. The API log records revoke HTTP 204 and snapshot HTTP 401 before cleanup. The client-side failure cause is unknown. | Readiness: `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\docker-readiness-controls-attempt2.txt`. Outer result: `C:\Users\Akash\.codex\evidence\AGENT_candidate-controls-9e972168a3cf42ef8a3e2277b195b4a4\result.json`; API log and runner output are in the same folder. Inner result and `pre-cleanup.json`: `C:\Users\Akash\.codex\evidence\AGENT_pi-candidate-b340a3f01bf2474ab205713de8337e66\result.json`. | The controls routines reached completion before the final-revoke failure. The overall controls-only runner did not pass. Inner cleanup failures were zero. The outer driver removed its Compose project, data root, and API listener. All recorded task PIDs were absent. The inner candidate-run temp root remains for failure inspection. No model server or inference ran. No requirement status changed. |
| Candidate controls-only attempt 3 (partial; overall FAIL) | Run the reviewed controls-only mode with actual Pi 1.6.1, fresh loopback API data, and no model server. Exercise the remaining cancellation, replay, and provider-collision checks. | The runner reached `candidate-provider-collision`, then failed because the pending candidate stream read did not stop after the stream closed. Safe records show the provider-conflict warning and successful Pi command response. The cause of the pending read is not established. No overall controls run passed. | Outer result, API log, and runner output: `C:\Users\Akash\.codex\evidence\AGENT_candidate-controls-2cc7d69127c04ccab3dc780535c73c30`. Inner result: `C:\Users\Akash\.codex\evidence\AGENT_pi-candidate-6c9b2ad2a23047c9aca944ed40c9e492\result.json`. | The driver removed its temporary root, Compose project, network, and API listener. No task-owned process remained; one other or unknown process addition was recorded and not stopped. No model server ran. The failed pending read does not verify complete controls acceptance. |
| Candidate controls-only attempt 4 (partial; overall FAIL; no model) | Run the reviewed current `ControlsOnly` runner through the approved API-only driver. Check set identity, queue cancellation, replay, branch limits, and provider ownership. | The actual Pi RPC process started, the embedded C# fixture definition compiled, and pairing completed. The deterministic `status-ack-monotonic` probe passed. The runner failed in `candidate-set-api-identity-queue-replay` on the late queued start assertion: expected HTTP 409, received HTTP 410 with `candidate_set_retired`. The set had become terminal after its sibling completed and the queued branch was cancelled; the server correctly rejected the delayed event through its tombstone. The runner stopped before the following SSE replay assertions and later budget/rate/provider-collision checks. No streaming fixture service or model server started. Static review found that extension recovery checks queued-cancel status only after HTTP 409. A delayed HTTP 410 can set local `stale_session` before terminal status reconciliation. The set is already terminal in this case, so source inspection found no server or user-interface change. The proposed narrow recovery guard has not been applied or tested. | Runner result and pre-cleanup record: `C:\Users\Akash\.codex\evidence\AGENT_pi-candidate-9c9cf1734b7448ca8ef34e82aedb22d5`. Outer driver/API/process records: `C:\Users\Akash\.codex\evidence\AGENT_candidate-controls-e4c9b345ce0b4f90970bb4c264bbbe6d`. Runner SHA-256 at execution `1D6FC222FBE899D80D808BE291ECA58347F92A76ECDE96C034BAE11B2E73CB8D`; reviewed driver SHA-256 `C9B9D25BCA93F3B3117719D3C12D3FDEC9B8D2441D27273DDD84C5DF5D755E9F`. | Both runner and driver exited 1; neither timed out. Cleanup failures were 0. The outer driver found zero remaining containers, networks, API listeners, owned processes, or unknown process additions, and removed its temporary root. Ports 3001/5173/9931 were closed. No requirement status changed. At attempt 4, the 410 correction had not run. Controls-only attempt 5 later ran that assertion and passed, as recorded in the next row. |
| Candidate controls-only attempt 5 (bounded controls; PASS; no model) | Run the corrected reviewed `ControlsOnly` runner with actual Pi 1.6.1, fresh temporary API data, the current server source bind, and the existing API image. Check candidate-set identity, queued-branch cancellation, terminal tombstones and replay, generation ordering, budgets and rate limits, provider collision cleanup, disable, and revoke. | The API-only Compose project started only the API container. The actual Pi RPC process paired the synthetic session. Provider-refresh ownership and the `status-ack-monotonic` probe passed. The corrected late-start assertion received HTTP 410 `candidate_set_retired`; the following completed-sibling/cancelled-branch SSE replay assertions passed. The runner then passed its byte/token/event budgets, rate-limit cases, provider-collision cleanup, disable, final revoke, and revoked-snapshot checks. The embedded fixture definition compiled, but the streaming listener did not start. No model server, inference, app, browser, or full candidate runner ran. | Inner result, events, pre-cleanup state, and process records: `C:\Users\Akash\.codex\evidence\AGENT_pi-candidate-620d7c2092404540b53a67472c2e2ce0`. Outer result, API log, Compose config/up/down logs, image identity, and process records: `C:\Users\Akash\.codex\evidence\AGENT_candidate-controls-0d086551547f47d7a1b938e57ba3dde2`. Runner SHA-256 `EC179FA9FEF24D08614038C14B0390528735C3E4677157A392089CB4F4F72B97`; reviewed driver SHA-256 `C9B9D25BCA93F3B3117719D3C12D3FDEC9B8D2441D27273DDD84C5DF5D755E9F`. The existing API image was `baobab-pi-23-2-build-agent-20261126-api:latest`, image SHA-256 `df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2`. | Runner and driver exited 0 without timeout. Inner and outer cleanup failures were zero. The driver removed the project and temporary root. No container, network, API listener, or owned process remained. Three other or unknown process additions were not stopped. Port 3001 was closed after cleanup. No requirement status changed. This scoped controls pass does not verify full PI-002 through PI-011, multi-branch panel UI, model behavior, real llama.cpp cancellation, or full context. |
| API-only lifecycle setup failure (no probe; no acceptance) | Use the existing API image with a unique Compose project, temporary data, and no build or pull. Start the API lifecycle check and verify health and cleanup. | The runner called Docker without the `compose` subcommand. Docker exited 125 with `unknown flag: --project-name` before Compose configuration. No API container, network, or probe ran. Temporary data and ports were removed. | `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\AGENT_sse-api-compose-state.json`; `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\AGENT_sse-api-setup-failure-cleanup-verification.json`. | Setup failure only. API lifecycle behavior remains unverified. No requirement status changed. |
| Product-panel browser attempt 1 (partial; no acceptance) | Use the approved isolated Traycer browser, temporary Pi 1.6.1 helper, app/API project, synthetic branch, and loopback stream fixture. Check pre-consent visibility, actual code entry and consent, candidate states, cancellation, and revoke. | The isolated browser loaded the app and clicked Pair Pi session. The first synthetic-marker count failed because the Traycer locator rejected the regular-expression target. No helper pairing request ran. No code was fetched or entered. No consent, claim, session transfer, candidate command, or fixture stream occurred. The helper stopped with zero candidates and zero fixture requests. Its Pi process exited 0. The driver removed the Compose project and temporary root. It recorded 29 other process additions; no unrelated process was stopped. | Browser record: `C:\Users\Akash\.codex\evidence\AGENT_product-panel-88fb427d2e5a47679571c5cf8c6e9e5f\browser-outcome.txt`. Helper and driver records are in the same directory: `helper-result.json`, `driver-result.json`, process inventories, Compose logs, and safe readiness data. | This attempt does not verify panel pairing, candidate UI, or revoke. The underlying locator failure is recorded. No full-flow retry or requirement promotion occurred. |
| Product-panel browser attempt 2 (partial; no acceptance) | Use the reviewed helper r2, driver r1, corrected browser steps r3, and an isolated Traycer browser. Check pre-consent visibility, actual code entry and consent, candidate states, cancellation, and revoke. | The app loaded and the `Pair Pi session` control opened the panel. Both exact synthetic marker counts were zero before consent. The next `/start` request failed in Traycer evaluation argument validation because the call nested `body: undefined`. The request did not reach the helper. No Pi pair, code transfer, consent, claim, session-text transfer, candidate, or provider request occurred. The helper recorded only `preconsent=empty`. It stopped with Pi exit 0 and zero fixture requests. | `C:\Users\Akash\.codex\evidence\AGENT_product-panel-576ae34583484d0a8d8ba7186f07ce99\browser-outcome.txt`; `helper-result.json`; `driver-result.json`; process inventories and Compose logs in the same directory. | Driver cleanup removed the unique Compose project, temporary data, helper, Pi process, fixture listeners, and app/API ports. The driver recorded two unrelated process additions, Traycer and Waterfox; it stopped neither. The isolated browser session was closed. This attempt does not verify pairing, candidate UI, cancellation, or revoke. No retry or requirement promotion occurred. |
| Product-panel browser attempt 3 (partial; no acceptance) | Use the approved r5 steps in the isolated Traycer browser with the reviewed helper/driver, synthetic Pi session, and local stream fixture. Check exact pre-consent markers, actual code entry/consent, snapshot markers, candidate states, cancellation, and revoke. | The app loaded and the panel opened. Both exact pre-consent marker counts were zero. The volatile code was entered in the password field; the consent checkbox was checked; and the actual approval button was clicked. The connected-label wait failed before observing the label because its timeout exceeded the Traycer locator limit of 30,000 ms. The claim outcome and post-consent snapshot were not observed. No candidate started; fixture requests remained zero. | Readiness record: `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\docker-readiness-panel-attempt3.txt`. Browser outcome: `C:\Users\Akash\.codex\evidence\AGENT_product-panel-c93a959c482a4e6cb17b122a0aa10a81\browser-outcome.txt`; helper and driver results are in the same directory. | Helper cleanup completed; Pi exited 0; fixture listeners/workers closed; no task containers, networks, listeners, or owned survivors remain; temporary root removed. Four other process additions (Traycer, Waterfox, and two associated processes) were recorded and not stopped. The isolated browser session was closed. This attempt does not verify pairing, snapshot display, candidate states, cancellation, or revoke. No retry or requirement promotion occurred. |
| Product-panel browser attempt 4 (partial; no acceptance) | Use the approved r6 steps in the isolated Traycer browser with the reviewed helper/driver, synthetic Pi session, and local stream fixture. Check pre-consent visibility, pairing consent, both initial snapshot markers, candidate states, cancellation, and revoke. | Pre-consent marker counts were 0/0. The code-field fill, consent check, approval click, connected-label wait, and both snapshot-marker waits completed. Candidate 1 reached pending, streaming, and completed. The browser cell then exceeded 120 seconds without returning a result object. Safe helper records show two candidate starts, two fixture requests completed naturally, zero aborts, and zero failures. The browser did not record candidate 2 cancellation or revoke. | Browser result: `C:\Users\Akash\.codex\evidence\AGENT_product-panel-6b8c8345848d4e9fa7a8957e07c80cc4\browser-outcome.txt`; helper result: `C:\Users\Akash\.codex\evidence\AGENT_product-panel-6b8c8345848d4e9fa7a8957e07c80cc4\helper-result.json`; driver result: `C:\Users\Akash\.codex\evidence\AGENT_product-panel-6b8c8345848d4e9fa7a8957e07c80cc4\driver-result.json`; process inventories and Compose logs are in the same directory. | Product-panel attempt 5 opened the app, observed zero pre-consent markers, started pairing, and completed code entry, consent, and approval. Cell 5 failed at its initial remainingTimeout guard before the connected waitFor call. No connection or snapshot marker was observed. Claim status is unavailable; no claim failure is inferred. The helper stopped and its resources were cleaned. No complete panel flow is verified. Cleanup completed with no owned survivors, containers, networks, listeners, or temporary root. Three unrelated process additions were recorded and not stopped. The isolated browser session was closed. No retry or requirement promotion occurred. |
| Panel deadline-budget sanity check (supporting only) | In an isolated `about:blank` browser context, check a positive 25-second cap, a 100-millisecond near-deadline budget, and expired-budget rejection. Make no network requests. | All three assertions returned true. The isolated browser session closed. | Source: `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\AGENT_panel-budget-sanity-r1.md`; SHA-256 `6390D69F4680954B8D51F762ADE99326F3BB6490C22FCE25020E1944767213FC`. Result: `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\AGENT_panel-budget-sanity-r1-result.txt`. | This check verifies only duration arithmetic. It does not verify a browser action, product flow, or panel acceptance. |
| Product-panel r9 readiness (no panel run) | Verify ports 3001/5173, existing API/app image identities, and restore the existing Docker engine once within 75 seconds. Do not build or pull. | Ports were free. The readiness result has `dockerProbes: []` because the wrapper stored image-inspection results in that field and did not retain the overwritten polling responses; the empty array does not prove that no info probe ran. The readiness after-snapshot recorded Docker Desktop PID 40376 as a child of PowerShell PID 25004; both were present in that snapshot. A later diagnostic snapshot found both absent. The launcher did not capture Desktop stdout/stderr or exit code. Shell cleanup could have ended the child, but an application exit is also possible; the evidence does not distinguish them. The effective context was `desktop-linux` at the expected pipe, with no endpoint overrides. `docker version` and `docker info` each exited 1 because the pipe path was not found. No Desktop/backend process remained in the later snapshot. WSL metadata says `timedOut=false`, exit `-1`, and output reports no running distributions; no timeout or termination was recorded, and the exit status is unexplained. The targeted log tail had no matching engine-start/error lines. No Compose project, app/API container, helper, Pi process, or panel flow started. | Readiness record and inventories: `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\AGENT_panel-r9-readiness-785cf68364f74e9a97367dff6fa432f5`. Read-only diagnostics: `C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\AGENT_docker-readonly-diagnostic-r2\result.json`, process inventories, and targeted log samples. | Setup failure only. No panel state was observed. Ports 3001 and 5173 remain free. Do not retry readiness or the panel flow under this release. Requirement counts do not change. |
| Docker startup observer r4 (diagnostic; no application flow) | Start Docker Desktop once if no existing process is present. Wait up to 75 seconds. Run one docker info probe with a five-second bound. Check the recorded process identity from a separate read-only command while the observer is active. | Desktop PID 38532 remained alive at the 75-second deadline. The single docker info probe exited 0 within five seconds and returned version 29.6.2. The result records no primary or cleanup error. The separate check found PID 38532 at the expected executable path with parent PowerShell PID 7208. Its creation timestamp differed from the observer record by 500 nanoseconds. The check ran before the 75-second observation ended. | Observer result, launch status, process inventories, stdout/stderr, and targeted log sample: C:\Users\Akash\.codex\evidence\AGENT_docker-start-observation-19721636b88c4134b5e69ed5c0d27ff5. Source: C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\AGENT_docker-startup-observer-r4.ps1, SHA-256 1946DA0D26A249833FB002971A2E7B2F15118385604631CEBA340942D659DDCC. Traycer shell ID e1b94066-bea5-43a7-9616-b2739428190c. | The engine answered during this observation. The result does not establish current Docker state or application acceptance. PowerShell returned to its prompt after writing the result. The Traycer shell then exited with code 0 at 2026-11-27T07:39:01.986Z. The agent did not stop the shell. No process check ran after the script returned because the shell exited. No container, API/app service, helper, Pi process, panel flow, build, or pull ran. The shell exit cause is unknown. Requirement counts did not change. |
| API-only lifecycle attempt 2 (setup failure; no probe) | Run the reviewed API-only driver and lifecycle probe against the existing API image with loopback access. Use the driver's readiness check. Do not build or pull. | The driver failed in docker-readiness because the Docker Desktop Linux engine pipe was missing. The observer PowerShell and Traycer shell had exited before this attempt. Image inspection, Compose configuration/startup, and the API probe did not run. The driver found no new task process and closed its checked ports. It did not verify the pre-existing container baseline. Its default before/after arrays were empty, so their equality is not evidence that existing containers were unchanged. The final docker ps diagnostic also failed while the engine was unavailable. The temporary root was removed. The evidence does not establish that shell exit caused the missing pipe. | Outcome and inventory interpretation: C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\AGENT_sse-api-only-run-outcome.json and AGENT_sse-api-only-run-inventory-interpretation.txt. Driver shell log: C:\Users\Akash\.traycer\commands\0887bc7c-c427-4510-a2c6-c04aa784edb2\bc7ccead-7b85-4637-aa1c-c88c9b4215d3\output.log. Driver SHA-256 8926471BC568F05F30722539E8219028AA2D6F5696EB51721A5AFEBB61B8C49D; probe SHA-256 A8EADD987C6BCE7EDFDC28B64D2A6D3BF7F2C114D6E00CF1307FDED3FEF05459. | Setup failure only. No API lifecycle assertion ran. This invocation created no Compose resource. The pre-existing container set remains unknown. The temporary root and task processes are absent. Ports were closed at exit. Requirement counts did not change. |
| Docker startup keeper r1 (bounded engine observation; keeper active) | Run the reviewed wrapper once in a monitored Traycer shell. Allow r4 to start Desktop only if absent and issue one bounded docker info request. Keep the same PowerShell process active. | The liveness summary at 2026-11-27T08:28:08Z showed holding status and an advanced heartbeat. Traycer shell 8e5467fa-50de-4571-b595-6d2cee6c1a4c remained running at 08:29:39Z and emitted a later heartbeat. Keeper and observer PID 40316 were present. Desktop PID 35464 was present at the expected path with parent PID 40316. Its normalized process creation time differed from the recorded value by 0.0007 ms. The single docker info probe exited 0 within five seconds and returned 29.6.2. The observer recorded no primary or cleanup error. | Keeper liveness summary: C:\Users\Akash\.codex\evidence\AGENT_docker-lived-observation-e79285cb5fff46599fc29bd29114c89a\keeper-liveness-summary-r1.json. Keeper status and release path are in the same root. Observer result: C:\Users\Akash\.codex\evidence\AGENT_docker-lived-observation-e79285cb5fff46599fc29bd29114c89a\AGENT_docker-start-observation-877a02fcc8f64ddfb2299fcdafede283\result.json. Traycer shell output is under C:\Users\Akash\.traycer\commands\0887bc7c-c427-4510-a2c6-c04aa784edb2\8e5467fa-50de-4571-b595-6d2cee6c1a4c. | Docker answered while its recorded PowerShell parent was active. This does not verify image availability, containers, API, app, Pi, model, panel, or section 23.2 acceptance. The later API-only lifecycle and panel attempts have separate execution records. After API and panel cleanup, the task-owned release signal was written. The Traycer shell exited normally with code 0. A separate post-release CIM check found Desktop PID 35464 present at its recorded executable path. No process stop action occurred. The later Desktop lifetime and any exit cause remain unknown. Requirement counts did not change. |
| API-only SSE lifecycle run (bounded pass; no requirement promotion) | Run the reviewed API-only lifecycle check through the local API. Use temporary data and the existing image. Do not build or pull. | Quiet-read cancellation completed. Revoke returned 204. The denied snapshot returned 401 with complete response bodies. The run matched five existing containers through cleanup and released its ports. The field readCompletedAfterDispose=false is a pre-cancel state flag. It does not mean a read continued after disposal. | Raw result: C:\Users\Akash\.codex\evidence\AGENT_sse-lifecycle-3ab3fe815f3947a785ea81e4b10158ff\result.json; process-before.csv and process-after.csv are in the same directory. | This verifies only the listed API-only lifecycle checks. It does not verify browser state, model behavior, or full FV-002 / PI-004 / section 23.2 acceptance. Counts did not change. |
| Product-panel attempt 5 (partial; flow timed out before connection) | Use the approved r9 steps, r3 helper, and r1 driver with an isolated Traycer browser, temporary Pi/API data, and synthetic fixture. Allow no more than two streams. | Cell 1 opened the app. Cell 2 found zero pre-consent markers. Cell 3 started the actual Pi pairing prompt. Cell 4 entered the real volatile code, checked consent, and clicked Approve. Cell 5 threw panel_deadline_expired in its initial remainingTimeout guard before the Connected read-only waitFor call. No connection or snapshot marker was observed. The claim status was not captured in the sanitized browser, helper, or driver records, so no claim failure is inferred. It did not start either candidate, cancel, or revoke. The reviewed shutdown cell found the flow deadline expired. A task-owned helper shutdown request then returned 204. | Safe browser outcome: C:\Users\Akash\.codex\evidence\AGENT_product-panel-e15cb97d757f4fd987831ab914441c45\browser-outcome-r1.json. R9 timing diagnosis: C:\Users\Akash\.codex\evidence\AGENT_baobab-pi-candidate-review-20261126\AGENT_product-panel-r9-timing-diagnosis-r1.md. Driver result and helper counters: driver-result.json and helper-result.json in the same directory. Source hashes are in browser-outcome-r1.json. | The driver exited with helper_stopped_cleanly and exit code 0. Containers, networks, listeners, and owned survivors were zero. The temporary root was removed. Two other or unknown process additions were recorded and left running. The isolated browser session closed. This attempt is not a complete panel pass. No retry or requirement promotion occurred. |
| Synthetic browser/store generation recovery (partial; no UI acceptance) | In the isolated built-in browser, keep the Pi panel closed and test the store with synthetic generation events. Clear the state in `finally`. | Generation 2 was accepted. A delayed generation 1 delta was ignored. Replay restored generation 2. Cleanup verified that capability, snapshot, and candidate were null. | `C:\Users\Akash\.codex\evidence\AGENT_baobab-23-2-build-20261126\browser-store-generation-gap.txt`; isolated browser profile at `http://localhost:5173/baobab/`. | Synthetic in-memory store behavior only. No API request, model call, or product panel interaction occurred. It does not verify candidate UI behavior or section 23.2 acceptance. |
| Pi extension install and session boundary (ARC-001, PI-001; partial FV-001/FV-003/FV-042) | Start from a fresh temporary Pi project, config, session, and API process. Use a synthetic session fixture. The installed Pi shall load the extension and exercise the scoped pairing/API protocol. | Follow-up run status is `PASS`. It installed and loaded the extension with Pi 1.6.1. The assertions covered anonymous denial, false consent, claim race and replay, tombstones, snapshot filtering and byte limits, authenticated SSE and a second snapshot connection, cancellation, revoke, disable, and session switching. The first run failed at a Boolean assertion and is preserved. | Pi 1.6.1; Bun 1.4.0; synthetic JSONL; isolated API/app; success record `C:\Users\Akash\.codex\evidence\AGENT_pi-session-boundary-95a49317c8dd4b089e560998dfcecf79\result.txt`; API log `C:\Users\Akash\.codex\evidence\AGENT_baobab-foundation-20261126\api-functional-run.log`; initial failure `C:\Users\Akash\.codex\evidence\AGENT_pi-session-boundary-fe135a4d3aa749af8a26a46bdb38f524`. | Complete for the foundation integration slice of ARC-001 and installation support PI-001. Partial for FV-001, FV-003, and FV-042. No model ran. It does not verify normal inference (FV-002), full graphical synchronization, or the remaining PI requirements. |
| FV-001 baseline-RPC package-resource attempt (FAIL_INCOMPLETE_OR_FAILED_PHASE; cleanup PASS; toggles not run) | Begin the isolated cached-Pi baseline-RPC resource-toggle procedure; record the baseline RPC observation before any configuration toggle. Executed procedure SHA-256 `6E46431BE7B35A3E3205B34E04651775AB39862ADE8753C069ADB49946D383CD`. | The attempt failed at baseline-RPC before any resource toggle; no API was part of this attempt. `scenarioStatus=FAIL_INCOMPLETE_OR_FAILED_PHASE`; zero scenario-result rows and zero config-action rows. Four recorded child processes exited 0 and were confirmed exited; cleanup passed. Elapsed time was approximately 84 seconds. Failure category is `RuntimeException`; cause is unknown and not inferred. | Receipt `C:\Users\Akash\.codex\evidence\AGENT_fv001-resource-2e72011a47aa4d07af96e6dfaddde37a\result.json`, SHA-256 `C89CEE0EBF1E7213C1BB2C26CBFAFE54C750794B4226E4A76235AD951B7EE345`. | Failure/setup observation only; no API, baseline result, or toggle acceptance. Keep separate from the successful retry; cleanup pass is not scenario pass. |
| FV-001 cached-Pi project-resource toggle retry (PASS for this exact configuration only; no tracker promotion) | Use cached Pi 1.6.1 CLI through pinned host Node 26.12.1. Install the pinned extension package in an isolated temporary project. In a genuine project-scoped `pi config --local` TTY, disable only `./src/extension.ts`, restart, re-enable and restart. Query fresh RPC `get_commands` at baseline/disabled/enabled; preserve and compare an unrelated project resource/settings sentinel. Procedure candidate SHA-256 `4FF0815FF3BF6C0E53ADB831F6A00F9C80EA6D745EF04D74A40F15F8365C8A36`; frozen source commit `568c15112827979b3eea92711c3c92fb08a85ed8`, archive SHA-256 `5C154044506212EC1F87EC30CB25F0E4D91D00847BA8C7821488A3154EBA4BD9`. | Baseline `baobabCount=1`, package filter `inherit`, sentinel count 1. Disabled `baobabCount=0`, filter `-src/extension.ts`, sentinel count 1. Re-enabled after restart `baobabCount=1`, filter `+src/extension.ts`, sentinel count 1. Disable/enable TTY actions exited 0. Pinned command provenance and unrelated-settings/sentinel comparison passed. Eight owned child records exited 0 and exit/descendant-exit confirmations were true; receipt does not contain numeric descendant exit codes. Cleanup passed. Elapsed time was approximately 117 seconds. | Receipt `C:\Users\Akash\.codex\evidence\AGENT_fv001-resource-1001d0ea7fe24555acea03a53b4edb1b\result.json`, SHA-256 `47EB52AF8F195A0C1DAF341A50ED679965E051491609BA8C0231F3F10499B4C2`. Node executable SHA-256 `1C63F1417E2E26D83CA9A9EC1D548524AB1305BC7209D90EBCA56257FF0D84ED`; Pi package manifest SHA-256 `1B53052F582C9CE50FA7CC4869C1CD96EFB6DCD3E311B8AF43F49DA54003A191`; CLI payload SHA-256 `E79626F2DD6F94AA45D30F3FA63CD84319A6EEFCD150B353CFAF274366926774`; 86-file bundle tree SHA-256 `0282975B652B8AB02898AB77A2F179D8A2C8FDB0B0977E0FCF6A3E1E1D5BA2F7`. Source pins: extension `2a83a4816ab95fb49808220740f424731aba51be`; package `589b674f07752757ae91971883929ceb0b33ab8b`; tool-run `12018d79a6986f7d728de8325772d2cb80b74579`; context-envelope `49aa11915ca9206449afe3b98f8167b13f134846`; llama-capabilities `3305af7b0aee59841bd9da7048905203d33b42d0`; tool-policy `4694862361e086a4e4995fd659deef1a43578ffc`. | Pass only for project-scoped resource enable/disable on this cached Pi 1.6.1/host Node 26.12.1 configuration. No native shim, Docker, model, normal Pi turn/FV-002, or PI-001 status/count promotion. |
| Browser connected, revoke, and reauthorization (partial FV-003/FV-042) | Use an isolated browser profile, empty Baobab landing page, fresh Pi 1.6.1 session with synthetic JSONL, and loopback-only API. Pairing shall require explicit consent and show only approved text. Revoke shall clear the view. | The landing panel opened without a conversation or model request. Submit stayed disabled before consent. After fresh consent, it showed `Connected · read only` and both synthetic visible markers. Revoke showed the revoked state and removed the markers. A new Pi code and consent restored the same synthetic session. Pi shutdown then cleared the view. | Built-in Traycer browser at `http://localhost:5173/baobab/`; DOM record `C:\Users\Akash\.codex\evidence\AGENT_baobab-foundation-20261126\browser-connected-flow.txt`; API summary/log `C:\Users\Akash\.codex\evidence\AGENT_baobab-foundation-20261126\api-browser-ui-summary.txt`, `api-browser-ui.log`; helper state/process records in the same evidence directory. | Connected, revoke, snapshot clearing, and fresh reauthorization passed. Browser transport reconnect without fresh pairing, expiry UI, full FV-042, and FV-002 remain unverified. The browser used native DOM click events after locator clicks did not change the two React controls. Screenshots were not used. |
| llama.cpp model smoke (ARC-017/TRN-032 partial) | Load the separate converted F16 Gemma file, list the served model, and return one raw 8-token completion. | One server load/list/raw completion passed in 12.838 seconds. Alias was `google/gemma-2b`; response predicted 8 tokens. PID 27216 exited and port 9931 closed. The server warned that `</s>` was overridden. | Run r4 status, models, completion, server log, and process evidence under `C:\Users\Akash\.codex\evidence\AGENT_pi-baobab-gemma2b-smoke-20261126-r4_*`. | Model smoke only. No gBench, training, adapter load, parity, quality, controller, or full FV-049/FV-050 acceptance ran. The after-port CSV is missing. |
| Unsloth import and device probe (ARC-016 partial) | Run one bounded import-only probe in the installed Studio Python environment. Use isolated generated-code, Hugging Face, and Torch caches. Do not load weights or start a trainer. | R1 stopped before Python because New-Item -LiteralPath is unsupported in this PowerShell command. No import ran in r1. Reviewed r2 exited 0 in 28.4 seconds. Imports passed. FastLanguageModel.from_pretrained, get_peft_model, for_training, SFTConfig, and SFTTrainer were callable. CUDA 13.0 was available with an RTX 4090 (CC 8.9, 25,479,479,296 bytes) and RTX 3080 (CC 8.6, 12,659,458,048 bytes). No CUDA query error occurred. | R1 operation-start, preflight, status, postcheck, and cleanup files; r2 status, stdout, stderr, preflight, cache cleanup, and before/after process records under C:\Users\Akash\.codex\evidence\AGENT_unsloth-runtime-import-20261126-r1_ and ...-r2_. | Import/device evidence only. The GPU ordering warning and two Torch deprecation warnings remain. The existing pip_check_ok=false condition remains. Cache and owned-process cleanup completed. No model load, trainer call, training, generation, or general compatibility test ran. ARC-016 remains In progress. |
| gBench endpoint attempts (ARC-021) | Start the existing Windows gBench CLI against the healthy local llama.cpp server. Verify tokenizer loading, endpoint readiness, planned chat requests, and result persistence. | R1 failed before requests because Python lacked fcntl. R2 failed because tokenizer-path validation rejected the local F: path. The focused Windows tokenizer test passed (1 passed, 0 skipped). R3 logged 14 generations, then failed to persist the performance file with WinError 123. R4 exited 0: one configuration succeeded, 12/12 measured requests completed, 0 failed/empty, 16 tokens each, and its performance JSON was saved. The server logged 2 warmups plus 12 measured generations (224 tokens total). | R1-R4 logs and results. R4 report SHA-256 213CA8FACB0F290C4C532BDD02380AE1AFEB2BDE5170FC856BE86AEFD99908F1; status and saved output under C:\Users\Akash\.codex\evidence\AGENT_gbench-gemma2b-endpoint-20261126-r4_results\11-26-114131\. Patch manifest: C:\Users\Akash\.codex\evidence\AGENT_gbench-local-patch-bundle-20261126\MANIFEST.txt. Existing-file test transcript: C:\Users\Akash\.codex\evidence\AGENT_gbench-artifact-path-existing-file-pytest-20261126.txt. PIDs 30480/5648 exited; port 9931 closed. | One local Windows CPU serving path passed. Results are not a baseline: one iteration, low confidence, TTFT/TPOT P50 and P99 invalid, ITL n=180, and throughput repeatability unassessed. Five file tests failed on Windows fcntl locking, and one lazy-quality monkeypatch test failed. The transcripts are labeled transcriptions. Cross-process locking, broader benchmark functions, quality, and instruction following remain unverified. The generic template is not native Gemma serialization. No full gBench suite passed. |
| Product-panel browser attempt 6 (bounded synthetic flow; no requirement promotion) | Use the reviewed r10 steps, helper r3, and driver r1 with an isolated Traycer browser, temporary Pi/API data, existing images, and the synthetic stream fixture. Check no pre-consent text, actual code/consent, initial snapshot, completion, cancellation, transport abort, and revoke. | The browser observed zero pre-consent markers, filled the actual pairing field with the volatile code, checked consent, and approved. It observed the connected read-only state and both synthetic snapshot markers. Candidate 1 reached pending and streaming; the synthetic helper /candidate/release-first endpoint allowed the fixture to complete; no product UI release control was used. Candidate 2 reached pending and streaming; the real cancel control produced a visible cancelled state and one fixture-observed transport abort before natural completion. Fixture metrics were 2 requests, 1 completed, 1 aborted, and 0 failures. Revoke cleared both markers. Claim status was not captured; no claim failure is inferred. The app used the committed single-candidate panel revision; the multi-branch controls were not exercised. | Safe browser result: `C:\Users\Akash\.codex\evidence\AGENT_product-panel-ba8b451e81d94a798199141f75583752\browser-safe-result-r2.json` (SHA-256 `D65B8EE6A61B4284F4150F3C0E4E324AACA3410D91EC6414069EF41E8EF9F57E`). Driver/helper results and process/Compose records are in the same directory. Steps r10 SHA-256 `9A5FBBCC9A8CC83F24E19387F7FDEC4578CA91E533BB678D698973F669058C79`; helper r3 SHA-256 `62AD586542AE931925F1C37B2937F8C8A0D933C94BD858FA614D7FEA66AA30BE`; driver r1 SHA-256 `79A5FE171E98114327E87D4FE2262DBD43D5C209754FD83DF87F1DBB01BA2603`. | The driver/helper reported exit 0, cleanup complete, no remaining task containers, networks, listeners, or owned processes, and a removed temporary root. Four other or unknown process additions were recorded and left running. Ports 3001, 5173, 61441, and 61440 closed. The isolated browser session closed. This checks only the synthetic panel and fixture transport. Real-model cancellation, complete context behavior, and full FV-002/PI-004/section 23.2 acceptance remain unverified. Requirement counts did not change. |
| Docker startup keeper r2 (single bounded engine observation; released) | Run the reviewed same-process keeper with the reviewed observer. Allow one bounded engine-info probe. Hold the keeper through the isolated panel attempt, then release the exact task-owned signal after cleanup. | The single probe exited 0 and returned Docker version 29.6.2. Keeper PID 36648 held through the panel run. After the release signal, Traycer shell `bfdd6163-7333-4b09-a546-c3dfbbe04704` exited 0 and keeper PID 36648 was absent. Desktop PID 35464 remained present at its recorded executable path. No process stop occurred. | Keeper status, observer result, and release audit: `C:\Users\Akash\.codex\evidence\AGENT_docker-lived-observation-72cc08dfd2514c43a17adfcb1db01357`; post-release audit SHA-256 `F8BF5B5FAB696AD7E746C26C06FC6461BC060FC899018AE03229CF1547DF22C2`. Panel driver project: `baobab-panel-ba8b451e81`. | This is one engine availability observation only. It does not establish model or application acceptance. The prior missing-pipe cause remains unknown. Desktop was not stopped. Requirement counts did not change. |
| Section 23.2 compiler-only checks (pass; functional verification pending) | Run the API and app TypeScript builds in isolated temporary containers. Then run the strict Pi source-only typecheck against installed Pi 1.6.1 declarations. Do not start services or run functional/model scenarios in this boundary. | API and app npm run build exited 0. The strict Pi source-only tsc check exited 0 with --skipLibCheck. The Vite build reported dynamic-import/chunk-splitting warnings and a chunk over 500 KiB. All six compiled application/extension files matched the reviewed r5 manifest before the check; the SRS and INTERFACE docs were updated after the check. No service, functional runner, fixture compile, Pi session, browser, or model ran. | Logs and exits: C:\Users\Akash\.codex\evidence\AGENT_baobab-compiler-check-20261127-r1\api-npm-build.log, api-npm-build.exit.txt, app-npm-build.log, app-npm-build.exit.txt, pi-typecheck.log, pi-typecheck.exit.txt. Exact command, image IDs, source identity, and cleanup are in the same directory. | Compiler checks only; no requirement promotion. The API build image uses Node 20. The earlier install record reports five npm audit advisories, and cookie@2.0.2 requires Node >=22. This phase did not change dependencies or claim exploitability or API runtime compatibility. The strict check used --skipLibCheck; full dependency declaration diagnostics were not checked in this phase. The multi-branch panel, functional runner, real model cancellation, full PI-004, full FV-002, and full section 23.2 remain unverified. The first post-build inventory omitted BAOBAB_TEST_DATA and failed during read-only Compose config; a corrected inventory passed. Cleanup removed the unique project resources and temp root; no service was started or port published. No commit or push occurred. |
| Candidate controls-only attempt 4 (API identity/queue/replay; overall FAIL) | Run the reviewed ControlsOnly runner through the existing API image in a fresh loopback-only project. Do not start app or model services. | Docker and the existing API image were ready. Actual Pi RPC started; provider-refresh ownership and the synthetic status/ack monotonic probe passed. Pairing and the synthetic snapshot completed. The runner failed in `candidate-set-api-identity-queue-replay`: after one branch completed and its queued sibling was cancelled, the late start returned 410 `candidate_set_retired`; the assertion expected 409. The server tombstone rejected the late event. This is a runner expectation mismatch, not accepted late data. Later budget, rate-limit, and provider-collision scenarios did not run. The embedded fixture definition compiled at startup; no fixture server or model stream started. | Inner result and safe records: `C:\Users\Akash\.codex\evidence\AGENT_pi-candidate-9c9cf1734b7448ca8ef34e82aedb22d5\result.json` and `pre-cleanup.json`. Outer driver/API/process records: `C:\Users\Akash\.codex\evidence\AGENT_candidate-controls-e4c9b345ce0b4f90970bb4c264bbbe6d`. Runner SHA-256 at execution `1D6FC222FBE899D80D808BE291ECA58347F92A76ECDE96C034BAE11B2E73CB8D`; driver SHA-256 `C9B9D25BCA93F3B3117719D3C12D3FDEC9B8D2441D27273DDD84C5DF5D755E9F`. The current runner contains a status-410 assertion correction; that source has not run. | Both driver and runner exited 1; no timeout or cleanup failure. The driver reports zero remaining containers, networks, listeners, owned processes, and unknown process additions; temporary root removed. Ports 3001/5173/9931 are closed. At this attempt, the status-correction assertion was unverified. Controls-only attempt 5 later passed the corrected assertion, as recorded in the next row. No requirement status changed. |
| Product multi-branch panel attempt 2 (r14; overall FAIL) | Use helper r5, driver r3, and steps r14 in the isolated Traycer browser. Pair actual Pi, consent, and exercise Branch 1 Cancel, sibling completion, Stop all, and Revoke with the synthetic provider. | The browser observed zero pre-consent markers, actual code-field transfer and consent, connected read-only, and two snapshot markers. Set 1 started. Branch 1 reached pending and streaming; Branch 2 was queued. The visible, enabled Branch 1 Cancel control returned. Cell 6 observed Branch 2 pending at 109,207 ms but did not observe streaming before its 13.5-second bound. The cell failed at 120,487 ms with `branch2_pending_streaming_not_observed`. No terminal-state, retained-output, Set 2, Stop all, or Revoke UI assertion ran. The helper reported 2 provider requests, 1 completed, 1 aborted, and 0 failures; the counters do not establish branch UI states. | Safe browser record: `C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-panel-ca7a608d03774840ab638ae3abe8b70c\browser-safe-result-r14.json` (SHA-256 `DF5664341A2F7743AA8BBD302893E42DEE05E30BBF09FD5CF29A5867F5FD7698`). Driver and helper results are in the same directory. Steps r14 SHA-256 `65F7515AFC6595241D4DC9784D6A99735ED87E8A1071888016C89310C907E980`; helper r5 SHA-256 `BD014F1CDB6BF0D8B9526DB2BBAA7A1B77FC42122C4EAB1724403AEE3202BDAA`; driver r3 SHA-256 `D8565E502879BF27F41ED54321832D44ADB849F12BA87205C35188E965C96DBB`. | Driver and helper exited 0. Cleanup found zero containers, networks, listeners, and owned survivors; the temporary root was removed. The isolated browser session closed. Ports 3001, 5173, 59734, and 59733 were closed. Eleven other process additions were recorded; the driver did not stop them. This attempt does not verify terminal UI states, sibling output retention, Stop all, Revoke, real-model cancellation, full context, or complete section 23.2 acceptance. A later source review found a parser rejection of valid no-delta streaming cancel/stop control events; that defect can interrupt the SSE stream but is not proven to have caused this attempt. The parser correction and consumer check are unexecuted, and the prior app build predates the correction. Requirement counts did not change. |
| App build after parser correction (PASS; no requirement promotion) | Run actual `npm run build` in a temporary app container from the existing pinned app image. Use read-only source binds, no pull/build, and no API service. | App `npm run build` exited 0. Vite built 2,500 modules. It emitted three dynamic-import warnings and one chunk-over-500-KiB warning; the largest chunk was about 1.46 MiB. | `C:\Users\Akash\.codex\evidence\AGENT_pi-sse-parser-consumer-validation-20261127-r1\app-npm-build.log` (SHA-256 `C82E9DFC35C662979F109E2F141630866DCE8FB9609823F8E75FC5A5A7421D63`); exit `app-npm-build.exit.txt`; result `app-build-result.json`. The build used app image ID `sha256:73db2c4858a81e861ade02d378053b04c599a132c3d5edd54af863c24db76d4c`. | This validates the app build only. It ran no API/Pi, browser, fixture, or model service. The app-only project was cleaned. No requirement status changed. |
| SSE parser consumer check (PASS; synthetic client scope) | Use the actual Vite `readPiSessionStream` and existing store callback. Feed bounded synthetic SSE for branch cancel followed by sibling events, stop-all control, and malformed events. Keep the panel unmounted and clear test state in `finally`. | All nine assertions passed. The consumer intercepted five synthetic stream fetches and delivered 14 candidate events. It accepted cancel and stop controls without deltas, preserved sibling event flow and text, rejected ordinary missing-delta streaming, control-with-delta, and stop-only controls. `finally` restored `fetch`, emptied the response queue, and cleared the synthetic pairing/store. | Safe result: `C:\Users\Akash\.codex\evidence\AGENT_pi-sse-parser-consumer-validation-20261127-r1\browser-safe-result.json` (SHA-256 `28A6895E11D178BA08B175091B4A608CA2D73B9DC0A6385968BD8DA4B89F6E1D`). App setup, build, process, and cleanup records are in the same directory. Check source, app-only command, override, parser diff, and manifest are in `C:\Users\Akash\.codex\evidence\AGENT_sse-parser-consumer-review-20261127-r1`. | The browser panel was unmounted. This used the real parser/store source with mocked `fetch` and in-memory SSE. It did not contact a server/API, Pi, or model, and is not product UI or server-emitted SSE evidence. The app-only project and isolated browser session were removed. The first setup summary had an erroneous service-list field; its original and correction record are retained, and a later label-based inventory confirmed only the app container ran. No requirement status changed. |
| Product multi-branch panel attempt 3 (r14 follow-up; overall FAIL) | Run the reviewed r14 steps, helper r5, and driver r3 in the isolated browser with actual Pi pairing and consent. Continue through the same bounded synthetic two-set UI flow only after code transfer succeeds. | The browser observed zero pre-consent markers and started the actual Pi pairing prompt. The code-transfer cell returned `filled:false` and raised `real_pairing_field_rejected_code`. The code and field contents were not returned. Consent, approval, connection, snapshot, candidate start, Cancel/Stop all/Revoke UI actions, and later assertions did not run. Claim status was not captured; no claim failure is inferred. | Safe browser record: `C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-panel-a20199475a414afbab4a962da78bcdcf\browser-safe-result-r15.json` (SHA-256 `3B8DA7AE5AF83C454B829CB21FDA57BD43B3E190B8AF2CEB74FB37026EFABA1A`). Driver and helper results are in the same directory. Steps r14 SHA-256 `65F7515AFC6595241D4DC9784D6A99735ED87E8A1071888016C89310C907E980`; helper r5 SHA-256 `BD014F1CDB6BF0D8B9526DB2BBAA7A1B77FC1B9BDF612D883B4287272CC587D2`; driver r3 SHA-256 `D8565E502879BF27F41ED54321832D44ADB849F12BA87205C35188E965C96DBB`. | Helper cleanup completed with Pi exit 0 and zero candidate starts/provider requests. Driver exit was 0; no containers, networks, listeners, owned survivors, or cleanup failures remain. The temporary root and isolated browser session were removed. Helper PID 25892 and Pi PID 42200 were absent in the post-cleanup check. Ports 3001, 5173, 9931, 50816, and 50815 are closed. Four other process additions were recorded and left untouched. The cause of code-field rejection is unknown. Steps r15 prepares an earlier form-presence check and safe transfer diagnostics; it has not run. No requirement counts or statuses changed. |
| Product multi-branch panel attempt 4 (r15; overall FAIL before code start) | Run the reviewed steps r15, helper r5, and driver r3. Click the actual Pair Pi session control and require the real visible pairing panel and password field before starting Pi pairing or fetching the one-time code. | The app opened in the isolated browser and the Pair Pi session click returned. Cell 2 did not check pre-consent markers because it did not observe the visible pairing panel, exact heading, unique visible/enabled password input, or associated label. It failed with `pairing_form_unavailable` at 52,651 ms overall. Cell 3 did not start the Pi pairing prompt and Cell 4 did not fetch the code. Consent, claim, connection, snapshot, candidate starts, product actions, and later assertions did not run. No code or form value was returned. | Safe result: `C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-panel-74455bc99afb48ba86830a6f4e1e827b\browser-safe-result-r15-panel-gate.json` (SHA-256 `338686DD3A63B1580BC05F335B7264E0AAF24F9A4A9688A3DEA05C0026B293B4`). Driver/helper records are in the same directory. Steps r15 SHA-256 `9DD159A6847A809B066D5A8F895D3F21C0E569C8C3587B92D30136374F4F4DB7`; helper r5 SHA-256 `BD014F1CDB6BF0D8B9526DB2BBAA7A1B77FC1B9BDF612D883B4287272CC587D2`; driver r3 SHA-256 `D8565E502879BF27F41ED54321832D44ADB849F12BA87205C35188E965C96DBB`. | Helper and Pi exited 0. Candidate starts/provider requests were zero. Driver exit was 0; no containers, networks, listeners, owned survivors, or cleanup failures remain. The temporary root and isolated browser session were removed. Helper/Pi PIDs 16980/29400 were absent. Ports 3001, 5173, 9931, 60341, and 60339 are closed. One other process addition was recorded and left untouched. Cause of the missing panel is unknown. No requirement counts or statuses changed. |
| App-only Pair Pi opener diagnostic (PASS; UI wiring only) | In an isolated app-only browser session, activate the actual visible and enabled Pair Pi session control and observe whether it mounts the pairing form. Do not start pairing or fetch a code. | One unique Pair Pi button was visible and enabled. The native DOM click returned. The pairing panel, heading, associated label, and one unique visible/enabled password field appeared within 829 ms. The panel and field were absent before the click. No code, API request, Pi command, consent, claim, connection, snapshot, or candidate action occurred. This confirms only the button-to-form mount path; it does not explain why the separate r15 locator-driven click did not mount the form. | Safe result: `C:\Users\Akash\.codex\evidence\AGENT_pi-opener-diagnostic-20261127-r1\browser-safe-result-opener-r1.json` (SHA-256 `29C28A83B94D747C74B0DF8792F9B4320F4746659E88616FC94626F0D8708E6C`). Diagnostic source SHA-256 `CDAB2F363F54E4AE30C467EF13FBFDB852D50AD5D17EA84BC218C111EEF33D62`; command SHA-256 `38267B9CBB115E6A68C31D43A54034DBF20AB2644919314A57FBD116924EB1DB`. Setup and cleanup records are in the same evidence directory. | The isolated browser closed. App-only Compose cleanup exited 0. No task containers, networks, or listeners remained. Ports 3001, 5173, and 9931 are closed. The five-container preexisting baseline was unchanged; no other process was stopped and Docker Desktop remained running. No pairing or candidate behavior was tested. Requirement counts and statuses did not change. |
| Product multi-branch panel attempt 5 (r16; overall FAIL at Branch 2 transient state) | Run the reviewed steps r16 with the actual Pi 1.6.1, real pairing form and consent, and bounded synthetic provider. | The app opened. The unique visible/enabled Pair Pi button was activated through the native DOM click and the real form mounted. One code fetch returned HTTP 200; the safe record confirms format and field acceptance without storing the value. Consent, approval, connected read-only, and both snapshot markers passed. Set 1 showed Branch 1 pending/streaming and Branch 2 queued. The visible/enabled Cancel branch 1 click returned. Branch 2 pending was observed at 193,893 ms, but Branch 2 streaming was not observed before the 13.5-second action-cell bound. The run failed at `branch2_transient_state_wait` with `branch2_pending_streaming_not_observed` at 205,790 ms. Branch terminal/output checks, Set 2, Stop all, and Revoke were not reached. The cause is unknown; helper counters do not prove branch UI state. | Safe result: `C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-panel-a81ffae468604651823efe890d68ac73\browser-safe-result-r16.json` (SHA-256 `508CB3D13A57063D50ECBDCF153F1E9FECDF739800C093168D11D02BE714CFE5`). Driver result SHA-256 `4719ABBB1234EE67D0E3335F07905653EC262CCBE2C13F149083173ED179DDE5`; helper result SHA-256 `238AA1BC347CEAB30639A5A910F75C03AEA15E448C86B8D49E5764072212DE90`. Steps r16 SHA-256 `8B009CE660A506209BAC907CA8FD32DDFF2526B91B5D89F4438DB66AA47CBB4`; helper r5 SHA-256 `BD014F1CDB6BF0D8B9526DB2BBAA7A1B77FC1B9BDF612D883B4287272CC587D2`; driver r3 SHA-256 `D8565E502879BF27F41ED54321832D44ADB849F12BA87205C35188E965C96DBB`; client parser source SHA-256 `9B657092FC2025941CFABFAA8580023C07ABC5BDD8C977D1569AA2BF38F108B2`. | The browser, helper, and Pi exited; helper and driver cleanup reported success. No task containers, networks, listeners, or owned survivors remain; the temporary root was removed. Ports 3001, 5173, 9931, 63047, and 63046 are closed. Four other process additions were recorded and left untouched. The isolated browser closed and Docker Desktop remained running. The first shell command failed in Git Bash before PowerShell or the driver started; no resources were created. The corrected command ran the sole UI attempt. No model or model server ran. Requirement counts did not change. |
| Product multi-branch r17 driver attempt (FAIL; timed out before candidate start) | Run the reviewed one-set UI diagnostic through pairing/consent, then observe one branch cancel and sibling completion. | The isolated browser passed the native Pair button/form gate, one code transfer (HTTP 200; no value stored), consent, approval, connected read-only state, and two snapshot markers. The safe browser flow remained at Cell 5 with `diagnosticObserverInstall` null. The helper recorded zero candidate starts and zero fixture requests. Cell 6 did not run, so no observer trace, candidate/branch assertion, Cancel action, terminal/output assertion, or fixture metric check was captured. The driver failed at its 12-minute manual-flow deadline. The cause is unknown. The parent-approved E8 source SHA-256 is `E8D6A57A8EC37451E0695226826E60E2AB6886BDF4E279967DE01FCB4CFA517A`. Earlier self-report and timeout artifacts record a conflicting `...F0FCE7D5C6C14BA` suffix; that report is retracted, and exact manually submitted cell bytes were not hashed, so executed-byte identity remains unverified. The reconciliation addendum is `C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-review-20261127-r1\E8-r17-source-identity-reconciliation.txt` (SHA-256 `14EE56C138A6DB61C44938CCC8ECA4430F6F34B97D4719A248F74E48E8D77439`). The corrected98D attempt is recorded in the next row. | Safe result `C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-panel-23ec0a0ddea24743a7bae66cbef0a7f1\browser-safe-result-r17-timeout.json` SHA-256 `9A5B1A4F82E5F90A59B7CC46327DD1CB1AB40D3FB58226A8668712D357095C08`; driver result SHA-256 `B574ED7F1D496C0DB99689ED211F46CAE9B7148954B582A99B460899A50AD450`; helper result SHA-256 `023F0A101B59F920BB31B93ADDCFD4930AC03937E3CBA6C1D8C709D7107CAF93`; manifest `MANIFEST-r17-timeout.txt` SHA-256 `1F8C2E0E35C9312279FD4D23B4E39625557E7C09AA7A1F5F8B2DAB5BDF298056`. | The driver reported zero task containers, networks, listeners, and owned survivors. The temporary root was removed and cleanup failures were empty. Helper cleanup completed and Pi exited 0. The browser session closed. Ports 3001, 5173, 9931, 53052, and 53051 are closed. Forty-four other process additions were left running; Docker Desktop remained running. No candidate runtime, branch state, or diagnostic trace was accepted. Counts and statuses did not change. |
| Product multi-branch r17 corrected98d attempt (FAIL at Cell 5; no candidate start) | Run the syntax-checked one-set diagnostic with actual pairing/consent, then one branch Cancel and sibling completion. | All eight JavaScript cells passed syntax-only compilation in host Node v26.12.1; this did not execute them. The single corrected98D browser flow then passed the native Pair button/form gate, one code transfer (HTTP 200; no value stored), consent/approval, and actual Pi prompt start. Cell 5 timed out waiting for `Connected · read only` after 25,009 ms. The safe flow stayed at `currentCell=cell5`, `currentStage=connected_wait`; `connectionObserved=false`, snapshot marker count was null, and claim status was not captured. Cell 6 did not run, so candidate starts, observer installation, fixture requests, branch Cancel, and branch output/terminal checks were absent. The reason the connected label was not observed is unknown. | Safe result `C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-panel-791a2367b45345e1b1f26658a94c783b\browser-safe-result-r17-corrected98d-cell5.json` SHA-256 `E6903A4D9FCD48BB84D6848AE8B619F3BD214BC609C3BBD4F501383E14F1315B`; driver result SHA-256 `A2B791DA9403FF4B4949DDA395D7A8EB70758ADD55355CF616D7A43E5630BD15`; helper result SHA-256 `1625108103C41E799E1344841141284DFFAE23F1F735C979DBEAA5A7A1E03780`. Syntax input `AGENT_r17-cells-syntax-only.js` SHA-256 `0CC08A63F9E9EF1D86C970D49203C2D64FB83F180B7C448A29BD16CC06936C32`; log SHA-256 `D3D4728177E6DA34028E356493B369BD831A3FAE27554BC2EB0F79DF0BC25BF8`; invocation record SHA-256 `874836F7B76A43BA8DE7ED3C52F70716B3202C727A9EF7740B6D007847F54C7F`. Corrected steps SHA-256 `98D2406FBA76CE0706CEE0FA679E0D39867F634CD7AD1974855D602A45796B10`. | Helper and driver exited 0 after cleanup. No task containers, networks, listeners, or owned survivors remain; temp root removed and cleanupFailures empty. Browser session closed. Ports 3001, 5173, 9931, 62833, 62831 closed. Eighteen other process additions were left untouched; Docker Desktop was not stopped. No candidate/model run. Counts and statuses unchanged. |
| R19 pairing-only diagnostic (PARTIAL; diagnostic_failed; no candidate) | Run the released pairing-stage cell once. Open the real form, transfer one volatile code, and collect only allowed pairing/connection telemetry. Do not generate candidates or start a model. | The isolated app loaded. The Pair button and form passed. The cell executed once with source SHA-256 `EEB67AC3A37A1104A452DBFD20E63A0FB1F6C044A0BC7B657D08698833668D1B`, control port 56919, and template SHA-256 `0037AF9DE2D9577CB9F90CD2A9CFBC0626184EBFDFE11673B7AE5D1A34BFA5DA`. Helper start returned HTTP 200; the code was fetched once and the field accepted it. The cell returned `diagnostic_failed` after 5,229 ms. `approvalAction` was null, no Connected label was observed, and the observer recorded only `unpaired` with no request events. The cause is unknown; no claim outcome is inferred. | Safe result `C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-review-20261127-r1\AGENT_multibranch-pairing-outcome-r19.json` SHA-256 `01C2ABBD32BFE1D836AE173A3A707FD3950787178B188E80090A746AD04F329B`. Source SHA and run details are in the same review bundle. | Driver shell `8893af0f-a101-46a0-8fea-c4e8164dfdfa` exited 0 after 149,277 ms. Helper shutdown/browser close passed. Zero task containers, networks, listeners, owned survivors, and remaining browser sessions; temp root removed. Targeted ports were released. SearchProtocolHost.exe was left untouched. No candidate, model, full UI control flow, or requirement acceptance ran. Counts and statuses did not change. |
| R20 pairing-only diagnostic (PASS within pairing/claim/connection scope; no candidate) | Run one external pairing-stage cell with actual Pair/form/code/consent/approval and safe route/connection observation. Do not start a candidate or model. | Source SHA-256 `5147B14482A13C79864999F693BC48BE80FA8AA3F02817583BAD5C06B2ACDBB8`; template SHA-256 `D655EFF755F4FEA4912D5CC7EF115BD29FE9579B3E789050DCCFC7DB8D6B0556`; control port 55514. Session/app and Pair/form passed. Helper start returned HTTP 200; one code fetch filled the field. Consent and the unique visible/enabled Approve control passed. The connected label appeared; observed requests were claim POST 200, snapshot GET 204, client-heartbeat POST 204, and stream GET 200. Store connection transitioned unpaired at 0 ms, connecting at 16 ms, connected at 26 ms. The cell completed in 5,333 ms. No candidate start, candidate/branch state, or model was involved. This does not explain prior locator/code-transfer failures and does not complete any full PI-002–PI-011 requirement. | Safe outcome `C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-review-20261127-r1\AGENT_multibranch-pairing-outcome-r20.json` SHA-256 `9487F6E48FB4F6CE1A1AA0505D01FD5065684D12C65B47DE288F51C49E3C755D`. Source manifest `AGENT_multibranch-pairing-diagnostic-r20-manifest.txt`; source SHA and helper/driver identities are recorded there. | Driver shell `a444d221-04e2-472c-aa75-67acfb2b854e` exited 0 after 149,277 ms. Helper shutdown, browser close, and observer cleanup passed. No task containers/networks/listeners/owned survivors, remaining browser sessions, or temporary root remain; targeted ports are clear. `SearchProtocolHost.exe` was left untouched. No candidate/model/full multi-branch UI check ran. Requirement counts did not change. |
| R21 driver timeout before browser-cell submission (no product execution) | Run the approved one-set pairing/sibling diagnostic through the in-page cell after the driver reports READY. | The driver started and reported READY, but no R21 source cell was submitted before its 12-minute browser-flow deadline. The outcome record confirms `sourceSubmitted=false`, `browserCellInvoked=false`, and no UI assertions, candidate start, consent, or approval. This is an orchestration timeout, not a product UI failure. | Safe outcome `C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-review-20261127-r1\AGENT_multibranch-pairing-outcome-r21-driver-timeout.json` SHA-256 `126E3139749946F1EC90AC9C4AD2A324730B217BB1F54CC8173746F3936EEAF2`; source SHA-256 `1B58204E806128143ED89109DFEF2FA81FD01AF09D889BE97E6E327317D4CEB3`; driver result SHA-256 `D64FC215E7BA7C254FD3BC5AFE5680C7D9C2E7684EF306E3A5ACB93A15E841A0`. | The driver exited 1 on deadline. It reported zero containers, networks, listeners, and owned survivors; temporary root removed; cleanupFailures empty; browser sessions remaining zero; ports released; no repo changes. No retry, requirement promotion, commit, or push followed. |
| R21 reader-r4 pairing and candidate-initial-state diagnostic (PARTIAL; no branch assertion) | Run the one-set pairing and store/DOM observation cell; proceed to branch actions only after initial candidate state is visible. | Pairing passed: actual Pair/form/code transfer, consent, Approve action, connected label, and store connection transition unpaired to connecting to connected were observed. The observer recorded claim POST 200, snapshot GET 204, client-heartbeat POST 204, and stream GET 200. The candidate-start RPC returned HTTP 200, but no set or branch state appeared in either store or DOM during the bounded initial-state wait. The cell ended after 18,849 ms at candidate_initial_states_not_observed; initial/final candidate metrics were null, and Branch 1 Cancel was not clicked. HTTP 200 does not establish that the candidate was accepted. The cause is unknown; no branch or sibling result is inferred. | Safe outcome C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-review-20261127-r1\AGENT_multibranch-pairing-outcome-r21-reader-r4.json SHA-256 A67D38A31B9945A578E238EF303EB54E2D3776D3F5A24278905EA947C41C1281; source SHA-256 1B58204E806128143ED89109DFEF2FA81FD01AF09D889BE97E6E327317D4CEB3 (46,254 bytes); reader SHA-256 0A62A29B20843A0E33AF388D421A6549BDD4481FF2832447F95B2B72058F57B6. | Pairing/candidate-observer cleanup and helper shutdown passed; browser closed, temporary root removed, and no task container, network, listener, or owned process remained. Cleanup failures and other process additions were zero. This is partial diagnostic evidence only. It does not establish candidate acceptance, branch behavior, model behavior, or section 23.2 acceptance. Requirement counts did not change. |
| R22-r2 one-set initial-branch UI diagnostic (PARTIAL; stopped before stream/cancel checks) | Run the reviewed pairing and snapshot-idle gate, start one set, and observe the initial branch states before attempting the bounded branch action. | Pair/form/code transfer, consent, approval, Connected state, and store transition unpaired to connecting to connected passed. The observer recorded claim POST 200, snapshot GET 204, heartbeat POST 204, and stream GET 200. The readiness gate found one user and one assistant marker, current-pair match, two visible entries, sequence 1, and an idle present snapshot. Candidate start returned HTTP 200 and the Pi RPC returned successfully; start-attempt and command-return counts were both 1. Both store and DOM showed set generation 1 active, Branch 1 pending, and Branch 2 queued. The helper then stopped at unknown_notification. Helper 6 treats notifications as warnings without severity, while production also emits informational notifications; the notification text was not retained. This does not establish a true precondition failure or identify the cause. No candidate provider request, streaming delta, Cancel action, sibling terminal/output assertion, second set, Stop all, or Revoke check followed. | Safe outcome C:\\Users\\Akash\\.codex\\evidence\\AGENT_product-multibranch-review-20261127-r1\\AGENT_multibranch-pairing-outcome-r22-r2.json SHA-256 9DC5A3E738018D20D77342C8F3A00A4FD213D0D35A28A2FDED39BB27DF900E0F; diagnostic source SHA-256 F5BD6A6DB3DE20F2D27200F8D38D1F6A628F2CD65989B031051BB7F2F53E8F3D, 50,800 bytes. | Cleanup passed: observers removed, helper stopped, browser closed, temporary root removed, all task containers/networks/listeners/owned processes absent, cleanup failures and other process additions zero. Fixture cleanup counters show zero requests, active, completed, aborted, or failed provider operations; candidate start attempt/return counters were 1/1. The result is partial UI/store evidence only. No candidate streaming, branch completion/cancel, model, full section 23.2, or requirement acceptance is established. Requirement counts did not change. |
| R23 one-set synthetic branch-cancel/sibling-completion UI check (PASS within selected scope; no full acceptance) | Run one fresh two-branch set with the actual pairing/consent flow, cancel Branch 1 through its visible control, and verify Branch 2 completes with retained output and exact fixture metrics. | Pairing/readiness passed at snapshot sequence 1 with two entries. The actual Branch 1 Cancel click returned; Branch 1 became cancelled and Branch 2 completed. Both nonempty-output regions were present. The store subscription observed Branch 2 streaming, but neither the DOM sampler nor the cell poll observed that intermediate streaming state; visible incremental sibling streaming remains unverified. Fixture metrics were initially one request/one active, then two requests/one completion/one abort/zero failures. The command made one candidate start and returned once. Notifications were pairing_active_info and candidate_branch_ready_info at info severity, with no warnings. Those R23 notifications do not resolve the separate R22 unknown_notification result. | Safe outcome C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-review-20261127-r1\AGENT_multibranch-pairing-outcome-r23.json SHA-256 0001692B2B41A31994DADCEF5EC96693554585349851549C7E7448BA964C189E; driver result C:\Users\Akash\.codex\evidence\AGENT_product-multibranch-panel-1036041c22124db8abf0e0ef15c6a229\driver-result.json SHA-256 3294B45571E43B890A7085029E4F93396A680CB3A4E01AE4885E3E3FD3E221AF. Cell SHA-256 8A62C287A74B05E311C2E1038342ED9A11D5F4BFE407CF99D50D5DDB54AF58D8, 57,570 bytes; helper9 SHA-256 D0DBE61305B7408B4D6577258C59EBE021DAB082284191CBFA24ABA6B5670F87; driver7 SHA-256 984663C3F61A431BCD3438962CD5E60C774AFE06FB9219E709A164E5DD6250ED. | The cell completed in 9,232 ms. Observer, helper, Pi, browser, temporary project, and listeners cleaned up; driver/helper exited 0, cleanup failures zero, no added other processes. This is one selected synthetic UI/fixture pass. It did not test Stop all, queued-branch cancellation, Revoke, a second set, model inference, visible incremental sibling streaming, or full section 23.2. Requirement counts did not change. |
| Review focus/rejection closeout (PASS within bounded scope; no requirement promotion) | Build the pinned app source, exercise the unchanged R4 store checker through exact-byte transport, then mount the actual PiSessionPanel and use synthetic client state with fixed intercepted local Pi-route responses. | App-only `npm run build` exited 0 and transformed 2,500 modules; exact R4 store check passed 40/40; rendered synthetic-client UI check passed 23/23 with zero unexpected routes and cleanup verified. | Build stdout `C:\Users\Akash\.codex\evidence\baobab-review-disposition-r3\build.stdout.log` SHA-256 `B7D52BBEE45B210C9843E9186A181850439B937B892FE39BE91F78DAFE718CF7`; build stderr SHA-256 `EF31ACD42CB582160FF764E1342F8CD1A1CE249A977EC1F306CAC6B9DB1B37DF`; build exit 0. Store result `C:\Users\Akash\.codex\evidence\baobab-review-disposition-r4-transport\exact-run-result.json` SHA-256 `F852B5FEC8A44C66BAE038DA414B3623EF3C1FEDB266AC1967835D22F3DCB9BF`; store source 27,214 bytes SHA-256 `115336FC52945209063C91CED0EC8F6B39232F67DB6FF4B8C5107FD56F65D83C`. UI result `C:\Users\Akash\.codex\evidence\baobab-review-controls-ui-check-r2\ui-run-result.json` SHA-256 `35B769ADA4729F58E21CB8C96AF53E5E6E4566D6CF778FBBFA87A7DAC879394D`; check source 19,537 bytes SHA-256 `CAFAAE23133E895CAF76E481BFD00D703C9866983BC338A13E82260A186CC778`. Cleanup and process snapshots are in the same run folders. | The app build ran after all five held-path pins matched; only the three production code files were compilation inputs. It is an app compiler pass only. The R4 browser identity basis was reader SHA before bind plus matching response metadata, exact 27,214-byte transfer, and fatal UTF-8; the browser did not compute a digest. UI result is synthetic client UI, not API/server/Pi/provider/model integration. UI exercised focus A, reject A, focus B, and undo A; explicit UI refocus of the rejected branch was not exercised, though store-level R4 covers reject-then-focus. No full RSN/PI/context/continuation/model acceptance or requirement promotion is claimed. |
| Candidate capability status report (PASS; focused and source-typecheck scopes only) | Existing extension-owned `/baobab status` reports adapter exposure apart from engine support; configured origin/model remain request-target metadata, not server/model identity. Format/interface revisions are distinct and no source commit is embedded. | Focused check exited 0: dynamically invoked the pure formatter with frozen fixtures and the real registered status handler against an in-memory API stub. The handler emitted one notice; the fetch guard stayed clear. The strict pinned-image typecheck of `extension.ts` exited 0. | Exact extension source SHA-256 `06CFD5DEC9C596C2ABBF9614428272FD69F20A696CDB9F02D31B3F1C907E7488`; focused checker SHA-256 `D091F3FE4DD34F09F15AD0F8D84B9E3D45E5219235902B6DBE0FFCE6988A5EF9`; check stdout SHA-256 `F7F0907160E16DBB4C301928F669B2E237330963D0580FF45BFCBDDEAA3AD35D`, stderr empty SHA-256 `E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855`, exit-file SHA-256 `9A271F2A916B0B6EE6CECB2426F0B3206EF074578BE55D9BC94F6F3FE3AB86AA`. Typecheck command SHA-256 `2C3E306A00BEC4A1D3D92829628581561CE34371431A775888F9C45837967A61`; result and cleanup addendum `C:/Users/Akash/.codex/evidence/baobab-capability-status-source-r2/typecheck-result-addendum.md` SHA-256 `C9E5BB5ABBA045CBC8A9BEDA02E382BCFC73AABFBABE0E5CCD56974F1519B498`. | Typecheck was source-only and used `--skipLibCheck`; dependency declarations were not independently checked. Stop/epoch/reset lifecycle claims are static source assertions, not Pi runtime evidence. No API/server/Pi/provider/model/inference or app runtime ran. Endpoint/server/model identity and engine support remain UNKNOWN. The report adds no gate; INF-003/INF-004 and section 23.2 remain partial/open. Existing Cancel/Stop all/AbortSignal behavior is unchanged. |
| Supplied-prefix request acceptance (single bounded local-model request; no requirement promotion) | With the pinned installed server, implementation DLL, template, and converted F16 file at the recorded path/size, start one owned CPU-only loopback server on 127.0.0.1:9931, require health readiness, read the model alias, and send exactly one fixed synthetic raw supplied-prefix completion request (n_predict 8, temperature 0, non-streaming). | PASS_WITHIN_REQUEST_ACCEPTANCE_SCOPE. Health readiness and the `google/gemma-2b` alias check passed. The one completion request returned nonempty bounded output: 8 predicted tokens, 32 characters, not truncated. No prompt or completion text is retained in the report. | Preflight: `C:\Users\Akash\.codex\evidence\AGENT_baobab-supplied-prefix-check-r1\prefix-probe-preflight-r2.json` SHA-256 `067DD57A2420B1D1A1A4FC8B0A0DD739CF2BCBEFDEEE9215FF3D138F7CAA80E7`. Result: `prefix-probe-run-result-r1.json` SHA-256 `3021F6D42AF5914DBD339278E212257B2DFD9B7515020A7B4468D816E6B15618`. Checker SHA-256 `9083128041D678F822EB042DE3ADFD58457C51EF019682AC8785737B064324FE`; runner at execution SHA-256 `BBB9546061AC4BBBF4B65BE8E4ED4BB81C41563609BFE4235856EE0F982E3B46`; fallback SHA-256 `2AAD8B9D915B36CB1C37759696762F5C4536288BCB75CE4A118A29F48E335C07`; server executable SHA-256 `CB0A7FE294A642184346501ECA4AAD56EA12FD3D383AD86E22B6AC180FA0B5A1`, implementation DLL SHA-256 `112C714141FCEDA23A9AC42BB71B9FD87E190886AA9DCEDBBBEEA13AF49BE815`, template SHA-256 `AD5F8CB5867ACAB6983E73AA1E4CB14272D43ECF81F8B69B32A2483FEA15C05B`. The converted F16 file was 5,018,535,424 bytes; its prior SHA-256 is historical reference only and was not recomputed. Launcher exit 0, checker exit 0. Cleanup record `run-r1/cleanup.json` SHA-256 `E55B3966B82DEC5AB28A28EAC5E8D8992BCC0E9EB6D2A32AECDD7CC008F46251`; server PID 424060 exited, no owned listener remained, port 9931 closed, cleanup verified. | This proves only bounded request acceptance at the run's configured local origin. It does not prove prefix echo, semantic continuation, inference-state restoration, checkpointing, quality, native reasoning, full context, Pi writeback, or active identity for future user-selected endpoints. The result's before/after llama-server process snapshots serialize as null for the filtered query; they establish only that no matching process was returned by that filtered query, not a full host-process delta. The historical wrong-pin preflight (`prefix-probe-preflight-failure-r1.json`), its explicit pin correction, and the separate accidental Bun GET attempt with unknown listener response remain preserved; none is rewritten as a capability pass/fail. The earlier parser-only PASS is a separate result and was not rerun. Requirement counts remain unchanged. |
| Pure applicable-context codec (earlier source revision; PASS at recorded pins) | Add one unwired normalized-data module under the Pi extension source. It checks caller-supplied grant version/expiry/revocation and recipient/pair/session/epoch/source-sequence/interface binding before payload access. Normalized record sourceEntryId/contentIndex remain separate provenance fields. It enforces class scope before record bodies, record ordering/tool-result association, and bounded lossless JSON serialization. | Focused checker passed 48 dynamic assertions for authorized/denied/stale fixtures, same-entry multi-content, post-result tool-call ID reuse, association failures, recognized credential-key refusal, immutability, and byte/depth/node/record bounds. Strict source-only TypeScript check exited 0 against pre-normalization source bytes; final source differs only by terminal CR/LF removal and no check was rerun after that whitespace-only change (record `source-eof-normalization-r1.json` SHA-256 `FCE97EDFBD2D9F93807EF214A5D079BD1D21EFABBE222846A45889BC0E0061E8`). | Final module `pi-baobab/src/context-envelope.ts` SHA-256 `A40FFAA1C15C95E4DBE52E47575160763A531453762084A33325D025E95D3CFF` (19,663 bytes); tested pre-normalization source SHA-256 `7A4D6DA3AE069612E292D5CAB296908A1241F01667F6D13BD073ACFEF264D569` (19,670 bytes); checker `context-envelope-check.mjs` SHA-256 `625C0729DBE53E0D2F1C003D24EED25AE5BAD663476877CFD0A7FA78067F4C9B` (10,852 bytes); focused result `bun-r2-result.json` SHA-256 `29DC75270DDC5F4D839DA45758D056B43816840BDD813B6C357ED03AF78CC66C`; strict check result `typecheck-r2-result.json` SHA-256 `91203E175E0C2C53E812D297E0992C8796239AE21BCD5E90F1FD5DC15A261FAC`; typecheck command review/addendum `typecheck-r2-command-addendum.txt` SHA-256 `41511B947B8400EE051C337D6F97ABBBF307B16BA5B10E480040CB434DF9A4CD`; preflight record `typecheck-r2-preflight-record.json` SHA-256 `52519C6957C60363CCAC69C2A572A94C96860B485E72102A72CC58C242EEF450`; result `typecheck-r2-result.json` SHA-256 `91203E175E0C2C53E812D297E0992C8796239AE21BCD5E90F1FD5DC15A261FAC`; recovery record for the prior r1 CID `cleanup-recovery-r3.json` SHA-256 `4B27579EBA6CF8C4279485C6C00640D0ABB3BC1A9B7030ADC54504B125A4FC93`; evidence map `codec-evidence-claim-map-r1.json` SHA-256 `16EC9740E7332A6691F1CA6A4CB985769EE26BA306CACA535D27DEBEB1775538`. | Source-only and unwired. Caller-validated grant is trusted input, not authenticated consent. `destinationId` is only a caller-supplied recipient label, not endpoint/model identity. Context coverage is caller-asserted complete and generation readiness is not established. Known credential/config key aliases in nested JSON are refused; arbitrary text, including tool arguments/results, is not scanned or redacted. Multimodal and unknown applicability fail closed. `--skipLibCheck` leaves dependency declarations unchecked. No SDK/session read, live Pi context, provider final-wire, generation, writeback, or continuation test ran. The interrupted typecheck r1 remains UNKNOWN with no exit. The r2 result confirms typecheck-r2 CID `64cfd3e0f0b09c08b9a149e0f539603b228e52179860b368b20f05ba7004d09f` absent by full-ID, exact-name, and task-label queries; no removal occurred. Cleanup-recovery-r3 pertains only to the earlier r1 CID `fcb316aa1b3f5358e177e5386db7e167ee3ec5d070774728b1a27fea4c338615` and confirms its later absence; it does not change the missing r1 compiler outcome. Requirement counts are unchanged. |
| One-time public-projection capture (current source; bounded synthetic validation; no requirement promotion) | `/baobab capture-context` requires full public-projection consent with a 60-second bound, no pre-consent accessor, then pair/session/epoch/leaf, bridge-snapshot freshness, `ctx.isIdle()`, abort-state and operation-owner checks before access. It preserves native text/tool-call/branchSummary/compactionSummary roles and source-position provenance; the grant uses an extension-local ordinal, not the bridge/native sequence. | 201 dynamically counted synthetic assertions passed; strict two-file source-only tsc exited 0 with --skipLibCheck. | Module B69CD48959CAF9A98E60990D99E685C3126E60E2648AEFF74C4254CF6E08ABB9; extension B9F7527FCCCC3939F2D3F6C486ECE9C67FBEE7D359D9FED65EA5C240CE3D5369; checker AA29E7603B8BE6ABA92DCEFE6D0B6B7E897FA45C09A0C916C6B434674D99079B. Checker result C:\Users\Akash\.codex\evidence\baobab-context-capture-source-r1\checker-run-result-r1.json SHA256 81237B09E8D222DDA1F952CE57EA1F095B00F4E81CAD5BA12F6F09C425FE2AB5; typecheck result typecheck-run-result-r1.json SHA256 9678308800387B3A436860BD2202747069735019790FCFBB38F9316548859254. | Narrow synthetic evidence only: intercepted API fetches, no live Pi/UI/session/provider/model. Payload remains command-local and is discarded; no secure-erasure claim. Unsupported blocks fail closed; recognized credential-key refusal is not arbitrary-text redaction. Applicable context, final provider request, endpoint identity, generation readiness, persistence and writeback remain unverified. The earlier 48-assertion codec PASS applies only to its earlier source pin; pre-execution review defects were not execution failures. No requirement or capability promotion. |
| Attempt 7 — cached Pi 1.6.1 direct Bun RPC fixture (scoped synthetic pass; no requirement promotion) | One task-owned helper on 127.0.0.1:3001 allowed only POST /api/pi/pairings, GET /api/pi/pairings/status, POST /api/pi/sessions/heartbeat, POST /api/pi/sessions/snapshot, POST /api/pi/pairings/cancel-registration, and POST /api/pi/sessions/revoke. It used the pinned cached Pi 1.6.1 Bun entry, temporary project/config/session, synthetic model metadata with a loopback reject-only endpoint, and two synthetic JSONL scenarios; deny and allow were scripted RPC responses. | PASS within this bounded scope. The supported fixture had 7 messages/6 blocks structurally. A scripted deny and scripted allow were matched, and the allow returned the expected fixed success notice reporting 7 messages/6 blocks; matching structural counts do not establish exact captured text or provenance. The unsupported image fixture caused whole-capture discard. Final local fixture counters were 12 requests, 2 each across the six routes, 0 rejected/unexpected, and firstFailure=null. snapshotCount=2 is the two pairing snapshot route posts; capture notice counters are not accepted payload snapshots. A/B/C checks passed: A parsed seven Python sources; B analyzed five pinned files with 0 unresolved globals; C passed 13 checker cases/181 assertions, including 2 metric frames, 7 runner query doubles, 2 final-reader stubs, and 0 live readers. | Run root `C:\Users\Akash\.codex\evidence\baobab-context-capture-rpc-review-r4b-bun-entry-b78de2ad11804bd9bb4805d04dcf4d23\future-run-20261130T122859Z-176e35dff5ba40868c91c520113e9577`; run-result SHA-256 `C6CE4522AE830B13D9DAB706F2E591FE1AD5EF22BC079BEFE948123D7ED7C771`; attempt outcome v4 SHA-256 `9822C1663386E68A32707680C1D5CD62774B38A6F8559CDDB33671C13020A1FF`; invocation SHA-256 `4DBE6A70B3FA19DFA7377F210806370DA5180E1D447520A4BB0ED090946F8717`; the command digest below is recomputed from the saved invocation literal, and the v4 outcome record is retained unchanged; command SHA-256 `E4DF87E02BA365245BAE3E3F50FEF9E3578BFED43890C0B4368958F282CD1FD7`. Process-before SHA-256 `5A99382F1AA7F2958D7C6CE6BD7FA70E6A31AEB551FDB403CFCDDED58572BD34`; process-after SHA-256 `3347238765E894A19497DAFE07E9F9024C4D042D5C81F23CA1F3992F4E3A37D2`; managed-shell output SHA-256 `248ACCFA10623AD8B9AF302DD3FE8341BE0469E6F11FFDDAE682D30D7E102421`; source/dependency pin manifest `diagnostic-source-manifest-r6-control-metrics-v21.json` SHA-256 `38BA17F5763588F46DAA21CDC073BADDD0A36B0DA13D8574334D2EEC5AFD0E15`, which records Bun/Python and cached SDK package/entry pins. Runner/helper/Job pins: `0BC208590831D1DAB8F82E1519BAEEAEE5EF3F08329FEA6DC8701D701CECBCE9` / `485021959F7841C0636F2DE37A16437D16C03A16B47C8CE422C045FA2C569247` / `1B4F2A31AF4946978BA12943A01D63EFAA336A481C00A232D3492D8B724051D2`; extension/codec pins `B9F7527FCCCC3939F2D3F6C486ECE9C67FBEE7D359D9FED65EA5C240CE3D5369` / `B69CD48959CAF9A98E60990D99E685C3126E60E2648AEFF74C4254CF6E08ABB9`; A/B/C result hashes `F0D98718EB76DDEA512E9C00454CF10FF7427F3B07B3C5E0CFA30AAB6D061B08` / `4E2F0FCF42FE6701A53F0B7B892D27D875AF0996509FEA2B5B02950CA6571287` / `6EF3BC16BB8229D75CB7510D04ADC904671DECFF2209499418A1531202EBBA9E`. | All 8 owned child records show captured identity, Job assignment at process creation, breakaway disabled, natural exit code 0, active family count 0, successful root/Job queries and release after verified exit, and no cleanup termination. Pipe-reader threads drained; stderr capture complete, no overflow, no raw text persisted, discarded bytes 0. Cleanup/evidence errors were 0 and the unique temp root was removed. Limits: scripted RPC is not visible human UI; denial does not prove zero accessor calls; message/block counts are fixture structure, not exact normalized text/provenance/final wire; cached direct Bun entry does not verify installed shim; synthetic metadata does not establish auth/model availability/inference/EngineSupport; full PI-004, continuation, storage and writeback remain unverified. At that attempt, the tracker recorded 425 total, 3 verified, 19 in progress, 0 blocked, 2 not started and 401 not assessed. |

Current capture raw evidence is under `C:\Users\Akash\.codex\evidence\baobab-context-capture-source-r1`: checker stdout `checker.stdout.log` (164 bytes, SHA-256 `F005FA290CC86588A1CB9747435DDB27EBC6A3046E9D1887C239F9190403296F`), stderr empty (SHA-256 `E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855`), exit `checker.exit.txt`=`0` (SHA-256 `9A271F2A916B0B6EE6CECB2426F0B3206EF074578BE55D9BC94F6F3FE3AB86AA`); tsc stdout/stderr empty with the same empty-file hash, exit `typecheck.exit.txt`=`0` with the same exit-file hash. Checker/typecheck JSON results preserve source pins, image/CID and cleanup detail. The typecheck CID `699ca1fafb3e8dce639ff56a41d8c2e8a2eed2b1dfb87f34e2b3121a14c78705` was absent by exact CID, name and task label after Docker `--rm`; full container inventory hashes matched before/after, and filtered process snapshots were empty. The checker invocation correction is additive and does not replace the original run result. The 48-assertion codec result is for the earlier module/checker pins only.

Historical disposition remains separate from these passes: the four earlier preflight failures remain failures; the earlier app-start/build/checker attempt retained unknown build/checker outcomes despite later cleanup; its first process baseline did not support a process delta; and the earlier manually transcribed 40-case checker result remains qualified because its submitted source bytes could not be recovered. The cleanup/audit and fidelity records remain preserved at `C:\Users\Akash\.codex\evidence\AGENT_baobab-review-disposition-cleanup-audit-r2-summary.txt`, `AGENT_baobab-review-disposition-app-only-audit-r1.json`, and `C:\Users\Akash\.codex\evidence\baobab-review-disposition-r3\phase2-source-fidelity-audit-addendum.txt`. The later exact-byte R4 and actual-component UI passes are distinct records and do not rewrite those outcomes. The initial phase-one process delta remains unverified; the later UI run has its own saved before/after process snapshots and cleanup record.

Attempt 7 does not rewrite attempts 1–6: all six earlier Pi RPC attempts failed before any scenario, all six cleanups were verified, and no cause was confirmed. The isolated v3/v4/v5 file-sharing checks and v4 checker failure remain failed history; v5b source-check results are separately recorded. See `C:\Users\Akash\.codex\evidence\baobab-context-capture-rpc-review-r4b-bun-entry-b78de2ad11804bd9bb4805d04dcf4d23\diagnostic-runtime-failure-ledger-r6-control-metrics-v21.json` SHA-256 `F5CD78CF6E9A1EF277B926493C95F17E9B9AC963678C14A5AF67C7B6048F9FD7`. The earlier 201-assertion synthetic codec/command check and strict two-file `tsc --skipLibCheck` remain distinct evidence; attempt 7 does not replace them.

### Candidate-output draft launch history and bounded verification — 2026-11-30

R4 launch/preflight history: the actual R4 checker wrapper call stopped at exact_name_preflight with exit 1 before any inner checker invocation or TSC. Its actual result is future-candidate-draft-r4-actual-run-luna-20261130T205227Z.json (SHA-256 1B73FFF31B5DB05AF673A4F8661C93A2FC581660BB60E5C7EEF2FA6D824ED0BF). A later exact-name filtered list query returned exit 0 with no rows, but this does not explain the earlier preflight stop; record future-candidate-checker-r4-exact-name-diagnostic-20261130.json (SHA-256 2CCA3B95D96EACA414FD340E1783F1194059F5C79796CAEEBAA71122F797CC05). An earlier operator handoff reused a pre-existing exit-127 result and represented it as a new invocation; that statement was explicitly corrected in the external orchestrator ledger (SHA-256 18CB8A2E0814C3BA40229E0EC18B117C53C6163FB2413D640CD808978B3CADB0). Preserve the older record as corrected history; do not classify it as a checker or product failure.

R5 checker and conditional TSC: the R5 checker wrapper returned zero with fixed PASS and postrunNameState absent. Checker output was 24 cases/317 assertions with seven source pins; case scopes were 15 pure-helper test cases, 4 static-wiring test cases, 3 actual-handler test cases exercising four actual handler functions, and 2 actual store-subscriber test cases using in-memory doubles. This is an assertion count, not 317 independent UI cases; no React render was exercised. The conditional strict app noEmit TSC check returned zero; tsconfig.app.json enables skipLibCheck, so installed dependency declarations are not fully checked. Result record future-candidate-draft-r5-checker-tsc-actual-result-20261130.json (SHA-256 9899D4FAEA5996139ADD34252408EC51C2B142DA5AA5867EE5B52B4F7C651D1D).

Vite-only bundle: the pinned image Vite 6.4.6 bundle transformed 2,500 modules and completed in 5.91 seconds with exit 0. It emitted three dynamic-import/chunking warnings and one chunk-over-500-KiB warning. Source/config/package mounts were read-only, network was none, pull was disabled, container root was read-only, and output/cache used tmpfs. Exact-name postrun state was absent and Docker --rm removed the container. Result record AGENT_baobab-vite-offline-build-r1-actual-result.json (SHA-256 79B57E4CD19324FC482488415E1F96EE8A86D879E9AB360BDE03CD0B872C1D38). The package-lock resolves Vite 6.4.1 while the image contains 6.4.6; the noted 13-dependency drift and lockfile reproducibility remain unresolved. No npm install occurred.

Rendered local-draft UI status (attempts 1–5): no attempt produced an accepted UI case. Attempt 1 failed while parsing the submitted transport cell before checker fetch (`fixture-transport-observation-r1.json`; addendum preserves the independent preliminary blank-session probe and its cleanup). Attempt 2 reached the checker but failed; its exact cause remains unresolved (`fixture-transport-observation-r2.json`). Attempt 3 failed at the requested 390px viewport operation; the underlying browser exception was not recovered (`fixture-transport-observation-r3.json`). A separate viewport-only diagnostic expired its 10-second observation timer and closed its owned session; this is not a captured browser exception (`blank-viewport-diagnostic-attempt-r1.json`). Attempt 4's wrapper call timed out after 120 seconds with no checker result (`fixture-transport-observation-r4.json`). Attempt 5 timed out during the pre-setup isolated blank-session host probe; the cleanup inventory found no matching session, but that does not prove cancellation (`fixture-transport-observation-r5.json`). The attempt-4/5 records and separate diagnostic are retained under `C:\Users\Akash\.codex\evidence\AGENT_baobab-local-candidate-draft-ui-r2-18828a6\rendered-ui-fixture-r1`. The 390px and 1280px responsive checks remain NOT RUN. No React UI pass, observed viewport, or cause is inferred.

Rendered local-draft Discard follow-up (PASS within synthetic intercepted scope; no requirement promotion): a later fixture rendered the actual PiSessionPanel with intercepted synthetic transport. Discard cleared the draft while preserving candidate/set identity, original text, and rejection; reopening created a fresh copy from the original text. Receipt `C:/Users/Akash/.codex/evidence/AGENT_baobab-graph-draft-discard-r1/render-result.json` SHA-256 `CBFF3B420F9AA038DEAFAC399E9E26932E39CB1BD15CB6E65238D33D418A3BB1`; panel blob `12da10a19e9db6a691af57e349793c90f96d5aee`; fixture blob `2c043950df269b3b4c58c1f9eb436fc2857ac425`. The receipt independently observed owned PIDs, port, and browser session absent; shell stop and browser close were reported. This does not establish live Pi/API/provider/model behavior, persistence, continuation, or full section 23.2 acceptance. The five earlier attempts and 390px/1280px checks remain as recorded above.

Rendered inert candidate-text follow-up (supporting evidence only; no requirement promotion): the actual PiSessionPanel rendered a synthetic candidate through intercepted synthetic transport. Fixture blob `8efec1ddf80ad6967f523f0b5f5329b1bc8b65ed` asserted the inert custom-tag-shaped original appeared as exact literal text and no matching element was created, alongside the existing Discard, identity, and request-count checks; panel blob `a1ba49fda0c622cec9203fccfb2c0047f2666c7a`. The initial reduced-input Phase 1 typecheck failed TS2307 because `src/types/research.ts` was omitted; its bundle and browser phases were not run. A separate full-source Phase 1 typecheck and bundle exited 0 (receipt SHA-256 `EB95CC1D00E9A8CCD34CA2DB2BB68F6C6CCF931DADB925C095172D214B994ECF`). The subsequent actual-browser result with synthetic transport recorded marker `PASS-audit-inert-20261206`, two successful ownership proofs, and independently observed owned process, port, and browser session absence: `C:/Users/Akash/.traycer/epics/0887bc7c-c427-4510-a2c6-c04aa784edb2/scratch/audit-inert-phase2-91f93471e713457ba0403dca7b9fa144/render-result.json` SHA-256 `6FCFA5D994E635DD2725DB0390E1548EEE1CF6047ADBDA4CF11FF641DBCEE206`. This scoped literal-rendering check does not establish live Pi or backend behavior, general prompt-injection resistance, or SEC-012 completion.

Prepared sealed-pair metadata rollback follow-up (synthetic supporting evidence; no status promotion): at `217f598`, fixture blob `588ab08068f58daf7cb8ff965338559fb9800dc4` (raw SHA-256 `D0AD4CF04E7BFFA6A68C59419B7361D56A1EC5E5C27CCAF52ACC0B91E049F8B5`) injects a publication audit failure and checks exact operation, pins, receipts and audit state through an independent SQLite observer, then re-verifies both sealed versions. The separate disposable-root run in `C:/Users/Akash/AppData/Local/Temp/baobab-prepared-pair-rollback-2d60` reported six zero phase exits and PASS child stdout SHA-256 `44B8F8484BB6E6196D0322D94C6ABD15B79F108148F9A442B2F1FD330DD477E6`. That stdout is byte-identical to the earlier fixture result; the distinct invocation and same-daemon cleanup are separately operator-reported. This does not establish production custody, crash safety, or filesystem/database atomicity.

Manual reconnect follow-up (synthetic rendered evidence; no status promotion): at `4fb71d7`, fixture blob `9e72f8be617330421b9f7084aea0e3ce17579a49` checked a manual reconnect while a retry was pending, including synthetic request-count and timer assertions. Browser result `C:/Users/Akash/.traycer/epics/0887bc7c-c427-4510-a2c6-c04aa784edb2/scratch/manual-reconnect-direct-proof-r1/render-result.json` SHA-256 `6BD888F4FB31288F8DBCB4749D2F9E7F8188534AE3375C59D7A1B7A65005615F` records PASS, one navigation, and a corrected marker read in the same loaded tab. The separate offline strict/build receipt SHA-256 is `7E863B2F13EAB498ED9E241A6A0995928CF74D36AE20F4E18635494B65A9315B`. The browser receipt records two pre-contact ownership proofs and observed absence of the owned processes, listener and browser session. This intercepted synthetic check does not establish live backend, real lease or authority behavior, or full FV-003.

Rendered draft byte-boundary follow-up (synthetic supporting evidence; no status promotion): at `31ef8b0`, fixture blob `8b31883fbc6b46d525ee41a1fbc9fa5e16d6d516` checked unchanged and blank draft controls, an exact 65,536-byte UTF-8 draft, rejection beyond that boundary, and preservation of original text. Browser result `C:/Users/Akash/.traycer/epics/0887bc7c-c427-4510-a2c6-c04aa784edb2/scratch/draft-byte-boundary-direct-proof-r1/render-result.json` SHA-256 `5955A09EECC9B917116154397BAA0FBEDD00D2A7F8CE92E78241D44380D76E3B` records PASS with one navigation and a 1076 CSS-pixel viewport. The separate offline receipt SHA-256 is `887C5A64C02D2CAEC52B0CCE3B79701057F86B7519A1E8BB6A64A864B29A48CC`. The browser receipt records two pre-contact ownership proofs and observed absence of owned processes, listener and session. This does not establish live authorization, persistence, 390px or 1280px layout checks, or full FV-006.

Feedback held-writer contention (supporting synthetic store evidence; no requirement promotion): fixture blob `a78a11b157ae261c874a36bfabca9df868965bd6` at `c9b95ba` uses independent SQLite connections to hold a writer reservation and check BUSY with unchanged rows and head, then a sequential winner and stale loser. The b84c child stdout `C:/Users/Akash/AppData/Local/Temp/baobab-feedback-store-check-b84c/stdout.log` SHA-256 `21B2ECCB90AA88E43BBD9A82C2F7D4C37B8BBB9D8360AE367A02ECF283C6F0B2` records numeric typecheck and Node exits 0. Its bytes match earlier stdout; exact invocation, outer exit, and cleanup attribution rely separately on Data worker `0e89acda`'s report that the released b84c invocation executed once. The fixture raw SHA-256 is `93332D2B92FDB245EBF9A2F87DE7C5D9D916D4A90B2E8DE4180F2F95E75695EB`. This does not establish production contention behavior.

Candidate terminal replay route (supporting synthetic route evidence; no requirement promotion): at `c674957`, route blob `04a129416c7cdd5eedb0f88460413eb1e857e447` and fixture blob `5e90ba362b4de3162c4eb0c41b47b5ea3ea06bd1` were reported with numeric 0 for strict typecheck with `skipLibCheck` and for synthetic Fastify inject/SQLite execution. Equal terminal replay returned 204, conflicting error code 409, omitted code 400, and the original terminal byte length remained unchanged. This relies on Runtime's A2A report `1b6b0afd-f5a7-418a-8d8a-be2fd438da64`, message `agent-msg-52a5e2d8-4131-4a7d-8bbb-11e6ba6d281b`; standalone raw exit and cleanup records were not located. It does not establish a live bridge or browser replay.

Rendered revoke warning recovery (supporting synthetic intercepted evidence; no requirement promotion): at `cce359f`, actual browser execution of panel blob `a1ba49fda0c622cec9203fccfb2c0047f2666c7a` and fixture blob `86687e7df8cc4ec5baa82c1fd26f7af56282bbc9` passed the synthetic revoke warning lifecycle and exact request counts. Result `C:/Users/Akash/.traycer/epics/0887bc7c-c427-4510-a2c6-c04aa784edb2/scratch/revoke-direct-proof-r2/render-result.json` SHA-256 `47871E7B61D4D367F01327D1369650F3DAE76A9A7689C55EB3FFF8A18763CBD8` records two matching ownership proofs and absence of the session, known processes, and listener. Cleanup record `server-cleanup.json` SHA-256 `A1CF833F99691269DF876B1741915A89DE8BAA01F1F72BE8CD249D770088D5DF`; the prior R1 failure `BCB21315...` remains separate. The result does not establish live server revocation or real lease expiry.

Candidate set-reason parser Phase 1 (supporting synthetic parser evidence; no requirement promotion): at `d211ac2`, transpiled parser blob `5351b776ff782d438ad6e50d73a59780298213bb` and fixture blob `b42657fd815822b461d47bdf31805d5559c0de5b` checked coalesced and split frames, distinct optional set and branch reason codes, legacy omission, and rejection of null, unknown, and unrelated fields. Result `C:/Users/Akash/.codex/evidence/AGENT_baobab-candidate-set-reason-check-r1/result.json` SHA-256 `CD54CC22C3213DAE0D2D3247A789FF0ABBB2F38348E6B67A8CE171F895DF2A8A` records exit 0 and exact container name and label absent. This is a transpiled-parser check with synthetic transport; semantic typecheck, server emission, store, panel, and Phase 2 were not established by this result.

Asset provenance is separate: the offline compile exited 2 at the conservative Node-global heuristic, after Rollup closure checks passed. Main manually accepted the exact generated asset pair for metadata finalization; this did not convert the compile to BUILD_OK. The pinned saved wrapper separately passed a syntax-only check, which did not run the checker. Neither result is rendered UI evidence. Evidence records: `fixture-build-observation-r1.json` and `fixture-build-observation-r1-correction.json` preserve the compile outcome and correction; `fixture-export-finalization-record-r1.json` records manual acceptance and the finalized asset metadata; `wrapper-parse-attempt-r1.json` records the separate saved-wrapper syntax-only PASS.

Active-tool inventory source-only validation (not Pi runtime): checker R2 passed 363 dynamic synthetic codec/registered-command assertions with in-memory SDK/UI fixtures and intercepted loopback fetches. The strict two-file `tsc --noEmit --strict --skipLibCheck` source check exited 0. Evidence root `C:\Users\Akash\.codex\evidence\baobab-context-capture-tool-inventory-r1`; checker result `checker-r2-result.json` SHA-256 `ED69B756C823A334C2FA9C2C0F1AE704FCCE1803B3E20CDA9BED7545CD0DFF3D`; typecheck result `typecheck-r1-result.json` SHA-256 `495035E3B70A054EF80B361609A28EE2BB841A7989CC089651300E6DCEA2B852`. Tested source pins: codec `9E68BA7380BDEA5EA5DB2EAAE8AE4F8325FCB4DB8C995AAAE5F42453C7942D5C`, extension `8DDD92B9FA40C260A6EB930E8602394A304B457C8163226E5ED6EC9A419CE06D`, R2 checker `35D58BD1687A577F7C7C9CC9DE6BD7D4ADA7ED4430F2297FA4B478475A5A5267`. The earlier projection-only 201-assertion check belongs to its own source revision; counts are not combined. Its separate R1 inventory-check attempt remains a failed assertion (`expected scope-projection-serialized`, actual `incomplete`, result `checker-r1-result.json`, SHA-256 `42DA568A8A27B4DA2B914E510BB3907493DFFD8BEC138FAA1C9807F89F880315`). The generic R1 assertion did not localize which of three positive status assertions failed. Later source review found the budget initialized after its first use; R2 moves one shared budget before both inventory and projection normalization. The source finding explains a defect but does not retroactively turn R1 into a pass or an SDK capability rejection. TypeBox compatibility is limited to pinned source and synthetic descriptor fixtures; it does not establish all tool schemas or provider-wire equivalence. `--skipLibCheck` leaves external declaration diagnostics outside the check. No live Pi tool inventory, visible human consent dialog, provider-final tool declarations, current live system prompt, model request, or PI-004 completeness was tested. The v4 prompt accessor addition is source-only and unverified.

System-prompt capture source slice (v4; no live Pi): checker R3 passed 418 dynamic synthetic assertions, and the strict two-file source-only TypeScript check exited 0 with `--skipLibCheck`. Checker result `checker-r3-result.json` SHA-256 `50CDCBCBA6A38F85CD7FF133B559D238D15A66728A4ADB090703D471612FAAF`; typecheck result `typecheck-r2-result.json` SHA-256 `3B890FEC2C9C517E286C23DBF718546607C3E8730E30374100DCC8FC9E9B4819`. Tested codec pin `F9D6A00DF1E7070C7267252382A635B60B7DB611168323E9FA85DDD5370A588D`; extension pin `392D6C71D68E139E579D7E4ED4039FE5E5BE58E6FE6FBF8AB7B9F58993B37668`; checker R3 pin `6DCE05749ED2F6E6990A8C3F369E6CBD85FD1411961DE7F7AC8C3309AC026556`. The R3 prompt fixture is synthetic. The accessor value is kept separate from stored projection system messages; the final provider prompt remains unknown. No live Pi accessor/session, visible human consent dialog, provider request, model, or generation was exercised.

Typecheck preflight history: an earlier pre-compiler attempt stopped at pinned image inspection because the Docker Linux engine pipe `npipe:////./pipe/dockerDesktopLinuxEngine` was unavailable; no compiler ran in that attempt. After Docker was reported available, the approved immutable-image typecheck completed as recorded above. Preserve the preflight blocker separately; do not treat it as a compiler failure or erase it because the later check passed.

Output-capture caveat: outer stdout/stderr are preserved as returned text fields; tool-reported outputBytes is metadata, not an independent raw-byte archive. The R4 result stores 68 UTF-8 stdout text bytes while the tool reports outputBytes=69; those values remain separate. The R5 result record preserves inner checker/TSC output file hashes and bytes separately. The R6 checker derivative adds cooperative animation-frame/import/page-operation bounds but was not run; attempt 5 stopped before server startup. No React render/browser interaction, API/Pi/model runtime, or requirement promotion follows. The tracker at those attempts recorded 425 total, 3 verified, 19 in progress, 0 blocked, 2 not started and 401 not assessed.

Scope binding and conversation resolver synthetic checks: the binding validator fixture reported 11 passing cases and the conversation resolver fixture reported 13 passing cases using local Bun. A strict five-file TypeScript `--noEmit --skipLibCheck` check also exited 0 using the pinned app image `sha256:73db2c4858a81e861ade02d378053b04c599a132c3d5edd54af863c24db76d4c`, with no network and a read-only worktree mount. The named container was absent before and after. The checks cover the reviewed synthetic inputs only; `--skipLibCheck` excludes external declaration diagnostics. They do not verify persisted scope catalogs, eligibility production, live authorization, UI integration, catalog revision rotation, or training operations. No requirement status is promoted by this evidence.

A standalone SQLite scope catalog source slice is implemented in `server/src/db/scope-catalog.ts`. Its temporary-file fixture and strict source typecheck passed as recorded below. It stores stable opaque scope IDs, display names, direct parent edges and catalog revision history, and returns the resolver’s exact snapshot shape. Revisions are equality tokens generated by the catalog owner; accepted changes (including rename) produce one new token, semantic no-ops preserve it, and expected-revision conflicts fail without mutation. The initializer now runs last in `initDatabase()` before Fastify setup; it validates persisted nonempty scope IDs/names and revision history, current revision membership, edge endpoints, self-edges and acyclicity and aborts startup on incompatible schema, orphan edges or cycles. Its transaction is limited to catalog DDL/seed/validation; earlier legacy and receipt initialization may commit independently. No requirement status is promoted. Scope-to-conversation association, authentication, scope eligibility, UI selection, live approval/training use, and deletion/retention remain deferred. The local conversation identity lives in Dexie and import creates a new ID, so association requires an authenticated resource adapter. Deletion requires an approved tombstone/reference/ID-reuse policy before a delete API can be added.

Scope catalog verification: `ScopeCatalogSyntheticCheck.ts` passed with exit 0, stdout `PASS ScopeCatalogSyntheticCheck`, empty stderr and no timeout under the 60-second cap. A strict four-input `tsc --noEmit --strict` check also passed with exit 0 and empty diagnostics under 60 seconds using pinned image `sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2`, network none, read-only mounts, tmpfs-only database and `--skipLibCheck`. Exact task names and labels were absent before and after. An earlier fixture attempt failed before assertions because the harness omitted its reopen callback; the corrected fixture then passed, with no product failure. Source pins: `server/src/db/index.ts` `A25384EE9B8FCA4B07D3323F61C528E837A295DA9F8A03F73E731AE3CD1F7E36`; `server/src/db/scope-catalog.ts` `8BE783B7E8DD4DA8DE49CA9413A269ADCEFE8CE197758FB09B3F5E548229ED7E`; `server/functional-tests/ScopeCatalogSyntheticCheck.ts` `F828D521711382ED245A259841F6A5D9ABC78E8E7ABEDD1ACC3E063CA79465EB`; resolver `src/types/resolveConversationScope.ts` remains the shipped source. In `initDatabase()`, the scope catalog initializer runs after receipt schema initialization and before conversation-resource capability initialization, before Fastify setup, but no route or resource-association endpoint is wired; it does not establish authentication, eligibility, resource association, UI, live training, or project assignment behavior. Requirement statuses remain unchanged. No production DB was accessed.

Conversation resource capability source slice (prior capability-only evidence and subsequent startup integration recorded separately; no requirement promotion): the standalone explicit repository mints a separate server UUID and returns a random 32-byte secret once; it stores only a SHA-256 verifier and authorizes/revokes only with the exact resource ID plus capability. Malformed, missing, wrong-resource, wrong-secret and revoked proofs share a denied result; revocation refuses an existing outer transaction to prevent savepoint success before commit. The earlier capability-only temporary-file fixture passed with exit 0 and fixed stdout `PASS ConversationResourceCapabilityCheck`; it emitted no credential values but did not exercise startup wiring. At that earlier capability-only source point, production startup wiring had not been added; the later check below verifies the current local initDatabase path. No route/client storage is wired; this is per-resource possession, not a named actor or scope membership. Deferred enrollment/authentication, local-only secret storage excluded from exports, fresh import/clone enrollment, rotation/recovery, and revision-bound scope authorization are recorded in the historical `36d9b75:pi-baobab/docs/TOOL-POLICY-HANDOFF.md`. An earlier strict source-only noEmit typecheck also passed with no diagnostics on the pre-startup-integration pins. Neither check used production DB/user data or dispatched tools. Tested source pins: `server/src/db/conversation-resource-capabilities.ts` `DD13E42C3D7EBA740B5EA8AE163797C8FE2F3A4F07144475F58FB937755D9FF8`; `server/functional-tests/ConversationResourceCapabilityCheck.ts` `E8533336CEE28D8876B8277B34B84D433FE33F0ACC72870136DD5CF14D2A56DB`.

Conversation resource capability startup integration: the updated `ConversationResourceCapabilityCheck.ts` fixture passed exit 0 with fixed stdout `PASS ConversationResourceCapabilityCheck`, empty stderr and no timeout under 60 seconds. It exercised create/reopen through `initDatabase()` plus incompatible capability schema preservation after earlier legacy/receipt/scope initialization. The strict source-only noEmit typecheck passed exit 0 with empty stdout/stderr under 60 seconds and compiled the capability source plus the fixture-imported startup path; `--skipLibCheck` remains enabled. Exact-name/label preflights and postchecks passed. Tested startup/fixture pins: `server/src/db/index.ts` `6BF8FCD2044A9C5F7C5245295B64D36FDE5C3D62D0565BEC8635BF6DFEB8235F`; `server/functional-tests/ConversationResourceCapabilityCheck.ts` `46A99982D4588D9ACAFFDD3264CA5FAD2E6900B162E358D5642C95F1D6A542D2`; capability source remains `DD13E42C3D7EBA740B5EA8AE163797C8FE2F3A4F07144475F58FB937755D9FF8`. No production database, user data or capability was accessed.

The isolated ToolDecision v1 evaluator passed the approved one-shot Bun fixture `pi-baobab/functional-tests/ToolPolicySyntheticCheck.ts` with exit 0, stdout `PASS ToolPolicySyntheticCheck`, empty stderr and no timeout under the 15-second cap. Evaluator SHA-256 `AA5D13C1DB59580D4F7FCD6E2E443E35FB46BB823A2B245F8FE9C66B1E165928` and fixture SHA-256 `555F4885B0E4A1DE212DF76BEFC9A9F2A241ED24374DF375353077127D4E8300` match the tested bytes. The fixture covers connected and unreconciled sequence zero, expiry, binding replacement, unknown facts, independent Pi and OS denials, an allowed read, and invalid sequences. Trusted current facts govern decisions. State-changing approval requires executor-side atomic consumption before effects. Live authority producers, enforcement, and integration remain outstanding. One offline strict two-file TypeScript check of the evaluator and fixture passed with exit 0, empty stdout and stderr, and no timeout under the 60-second cap. It used the reviewed immutable image, read-only mounts, and `--noEmit --strict --allowImportingTsExtensions --skipLibCheck`. The source and fixture hashes remained unchanged, and the compiler container was absent by exact name and task label after exit. Dependency declaration diagnostics were outside the check because `--skipLibCheck` was enabled. See the evaluator handoff (historical `36d9b75:pi-baobab/docs/TOOL-POLICY-HANDOFF.md`). Requirement counts are unchanged.

The pure llama.cpp CapabilityReport evaluator passed its one-shot synthetic check with exit 0, stdout marker `CAPABILITY_DECISION_CHECK_PASS`, empty stderr, and no timeout under the 15-second cap. Evaluator SHA-256 `8117630BEF26B03C97E5CFF6BCB5C66E250BC014B541566FF719D44A7936DE88` and check SHA-256 `DDDCE907D42D4D3C6C47646FEC4B314810AE481189BBE672CC8AC354D9529E5C` identify the tested bytes. The check exercised an exact supported observation, stale endpoint identities after restart or adapter or template changes, operation mismatch, missing evidence, and exact unsupported evidence. Trusted live RuntimeIdentity production, status and dispatch integration, and FV-011 integration verification remain pending. See the [consumer handoff](LLAMA_CAPABILITIES.md). Requirement counts are unchanged.

The offline strict TypeScript check of only the CapabilityReport evaluator and synthetic check source passed with exit 0, empty stdout and stderr, and no timeout under the 60-second cap. It used Docker context `desktop-linux`, pinned compiler image `sha256:73db2c4858a81e861ade02d378053b04c599a132c3d5edd54af863c24db76d4c`, read-only mounts, no network, and `--noEmit --strict --skipLibCheck`. The reviewed file hashes matched before and after the run. The compiler container was absent by exact name and task label before and after. Dependency declaration diagnostics were outside the check because `--skipLibCheck` was enabled. Live runtime binding and dispatch integration remain pending.

Tool receipt synthetic fixture and source-only typecheck (supporting evidence; no requirement promotion): fixture result `C:\Users\Akash\.codex\evidence\baobab-tool-receipt-fixture-r1.json`, SHA-256 `436D72B7B9B137D4DD3E5A5373D253A3A83A682383E796F4108F6ABD6713068E`, records exit 0, stdout `PASS ToolReceiptSyntheticCheck`, and empty stderr. It exercised overlapping executor calls over two connections to one temporary file-backed SQLite database, plus close/reopen receipt observations with simulated grant state and a dispatch spy. It demonstrates overlapping attempts in one process and reopen behavior; it does not simulate abrupt process death or prove durability on every host filesystem. The fixture source pins were `server/src/db/tool-receipts.ts` `98C2C427CC2D371830FA08CDDAA7FCAE23721B1A7312E7278C0D13B7507E9602`, `server/src/db/tool-receipt-contract.d.ts` `A0EF37F492D287348927F5AC78A2A71D5AB6E9283383E7698628C8AE97FA1532`, `server/functional-tests/ToolReceiptSyntheticCheck.ts` `2B444BFAA6D5D06FE0F3F75CB78D5100B172E8F510B5EA803C9F2E5E61C9C4CB`, `pi-baobab/src/tool-run.ts` `EDF8EB3B5769FB54C8284236F3C5E05AC5405DC9D769D0B61BD1E5D35720BF3E`, and handoff `pi-baobab/docs/TOOL-RECEIPT-HANDOFF.md` `BE64F9404039D81BA927EAEB442F805AF80735DF35132EB9140E9B44E8E64799`. The separate strict `tsc --noEmit` check exited 0 with empty stderr and no timeout under a 60-second outer cap. It used image `sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2`, `--network=none`, a read-only container filesystem, read-only source mounts, and the documented strict compiler options with `--skipLibCheck`. Before `tsc`, the command verified the compiler executable and required Node and better-sqlite3 type declaration files; stdout was `DEPENDENCY_PRECHECK_OK`. The exact task container name and label were absent before and after. The check covers the fixture and imported source under those options; `--skipLibCheck` excludes diagnostics inside installed declaration files. At this point startup migration wiring and initialization compatibility were not exercised. The subsequent initialization record below is limited to a temporary database and does not establish production startup or database behavior. No requirement status changed.

Receipt schema initialization (supporting synthetic evidence; no requirement promotion): `server/functional-tests/ToolReceiptInitializationCheck.ts` passed seven temporary-database cases with exit 0, stdout `PASS ToolReceiptInitializationCheck`, empty stderr, and no timeout under the 60-second cap. It covered fresh creation, an existing legacy database with rows and a compatible receipt table, rejection and preservation of a weakened v1 CHECK constraint, rejection of altered CHECK literals (`'INTENT'` and `'in tent'`), rollback after CREATE when the store rejects an in-memory connection, and preservation of WAL plus `synchronous=NORMAL` with receipt writes refused and no row added. The forced failure occurs after legacy `project_files` initialization but inside the receipt-schema transaction: the test confirms legacy initialization remains while the newly created receipt table rolls back. This does not exercise a production database or server listener. Source pins: `server/src/db/index.ts` `2CAD9A4C2587D5FFCC6F0373A612E7B531BB2996CE154618629DA0105ECBBFEC`; `server/src/db/tool-receipts.ts` `A93ECCC0641DB721E6C6223DF2D3D9927B8A414F79DA6DE33663054B93864443`; initialization fixture `CFE9B0AF58E71DA180A6361A47BC867F5163F0D4E38EA509A257030998C83FBA`. A strict five-input TypeScript `--noEmit --strict` check exited 0 with empty compiler diagnostics and no timeout under a separate 60-second cap using the same pinned image, no network, read-only mounts and `--skipLibCheck`; the dependency precheck passed. The shared journal/synchronous settings are not changed by receipt initialization; the existing receipt write guard continues to require WAL or DELETE and FULL or EXTRA. These checks do not establish production DB migration behavior, authoritative live approval consumption, Pi/OS effect enforcement, dispatch integration, or successful external effects.

Tool approval authority source slice (implementation prepared; bounded verification passed; no requirement promotion): the authority stores pair-scoped grants in SQLite, requires an explicit synthetic confirmation record bound to one full canonical operation binding, prevents confirmation replay, atomically consumes only a matching persisted receipt intent, and correlates consumption to invocation/decision IDs for read-only recovery. Current pairing/binding facts are supplied only by an internal synthetic provider. The explicit authority initialization operation revokes unspent grants while preserving consumed correlations; it is not wired into production startup in this source slice. This assumes one API process owns the database. Per-pair revoke/loss/replacement and expiry are fail-closed, and writes retain the FULL/EXTRA durability requirement without changing shared settings. This source boundary is not wired to authenticated browser confirmation or dispatch; the authority fixture and strict typecheck results are recorded below. Public Pi SDK 1.6.1 `getAllTools()` exposes tool metadata but not handler identity and supplies no registry generation, so same-metadata handler replacement cannot be detected and stale approvals cannot be safely rebound. **Owner:** future Pi-side registry adapter owner (not assigned). **Unblock condition:** supported public SDK generation/identity changes on implementation-only replacement and is bound to the operation. **Acceptance:** after approving a tool, replace only its execute handler while keeping descriptive metadata unchanged; the old grant must fail and produce zero dispatches, and only a new generation plus explicit confirmation may authorize it. Future authenticated confirmation wiring, authoritative scope eligibility, route-level revoke hooks, and live dispatch remain pending. This source status does not promote any requirement or establish live Pi/tool behavior.

The authority’s trusted confirmation record carries `confirmedAtMs` and `expiresAtMs`; its validity is capped at 60 seconds, and issuance checks `confirmedAtMs <= issueTime < confirmation expiry` inside the transaction that resolves current facts and persists the grant. Grant expiry cannot exceed confirmation or current pair lease expiry. Consumption samples and validates the clock after current-fact lookup; negative, fractional, rewound or expired times fail closed, and equality at approval or pair lease expiry is denied. These timing cases are covered by the passed temporary-DB fixture.

Bounded verification completed: the corrected `ToolApprovalAuthorityCheck.ts` passed once with exit 0, stdout `PASS ToolApprovalAuthorityCheck`, empty stderr, and no timeout under the 60-second cap. A separate strict five-input `tsc --noEmit --strict` check passed with exit 0, empty diagnostics, and no timeout under 60 seconds using the same immutable image, no network and read-only source mounts; `--skipLibCheck` excludes external declaration diagnostics. Exact-name/label preflight and cleanup passed. One earlier typecheck-wrapper attempt failed at shell parsing before Docker/compiler launch; the single corrected command succeeded. The existing `ToolReceiptInitializationCheck.ts` fixture was not rerun. Source pins: `server/src/db/tool-approvals.ts` `31E333444B1B31A94B9A55BB80ACDF9E77DB1D69AFD1C7F46493F247AE482A99`; `server/functional-tests/ToolApprovalAuthorityCheck.ts` `2E8419BED8DBD13E71918541D72871FF9437079CC3E5F8845F966A91E9510520`; `server/src/db/tool-receipt-contract.d.ts` `C4F00C64048600DAA5AB78AA79C0ECEC9642635EE572564B407C2E452E61FBEA`; receipt initialization check remains at published SHA `CFE9B0AF58E71DA180A6361A47BC867F5163F0D4E38EA509A257030998C83FBA`.

Local conversation credential storage (supporting evidence; no requirement promotion): browser-only Dexie v12 storage keeps each conversation's server resource ID and secret outside the `Conversation` row, keyed only by local `conversationId`. Add refuses a missing conversation and duplicate enrollment, persists only the explicit `conversationId`, `resourceId`, and `secret` fields, and deletion removes nodes, conversation and credential in one transaction. Import uses the existing real store operation, remaps the local conversation ID and does not copy credentials. The bounded isolated browser check passed with exact marker `PASS ConversationResourceCredentialDexieCheck`; it verified v11 store/data preservation, empty v12 credential store, preserved `projectId` and settings marker, exact persisted fields, missing/duplicate refusal, import isolation and direct credential-row absence after deletion. The check used synthetic data in an isolated browser profile and a task-owned static bundle; it did not invoke the export/download serializer.

The fixture bundle was produced once with Vite 6.4.6 in pinned image `sha256:73db2c4858a81e861ade02d378053b04c599a132c3d5edd54af863c24db76d4c`, network disabled, read-only lane source/config mounts and a task-owned output mount. It transformed 366 modules, produced seven bounded files totaling 765,216 bytes, and exited 0. A Vite chunk-placement warning mentioned `src/api/claude.ts`; no API service or API assertion was part of this check. The isolated browser used host `4ae64884-481f-42c4-b8ca-1889f619b056`, a loopback-only Python static server, and returned the exact PASS marker above. A strict app `tsconfig.app.json` TypeScript `--noEmit` check then exited 0 with empty stdout and stderr using the same pinned image, network none, read-only source/config mounts and no host Node/npm; `strict` is enabled and `skipLibCheck` remains enabled, so installed declaration files were not checked. Exact task name/label postchecks passed. Final cleanup verified the server PID absent, port 5189 clear, generated output absent, and build container absent. The first cleanup command's `Wait-Process` saw the already-exited PID; a follow-up confirmed absence before removing the exact resolved, non-reparse task output directory. The no-emit result record is `typecheck-result-r1.json`, SHA-256 `AFBBAA220D46F31BD1198A51DC3C5BF804FD4E2385D42E5B6FDE5D368EF8E1D1`.

Two earlier setup failures remain recorded separately: the initial app-dev attempt timed out at host readiness and ran no browser check; the first static attempt passed read-only preflight but failed at PowerShell output-directory setup (`New-Item -LiteralPath`) before the bundle started. The corrected command completed the bounded bundle/browser check above. Evidence records: `C:\Users\Akash\.codex\evidence\AGENT_baobab-conversation-resource-credential-check-r1\runtime-result-r1.json` (app-dev readiness failure); `static-attempt-setup-failure-r1.json` (pre-build command failure); `static-bundle-result-r1.json` (bundle inventory); `static-attempt-result-r1.json` SHA-256 `1BC597AD02B6A36325CDF1EA6791750651C4E90FF043563999859667EA7CAF52` (browser and final cleanup); `typecheck-result-r1.json` SHA-256 `AFBBAA220D46F31BD1198A51DC3C5BF804FD4E2385D42E5B6FDE5D368EF8E1D1` (strict no-emit check). Source pins: `src/db/conversationResourceCredentials.ts` `97F808E021A8E1055A5E0C4A2AFF1347472248A3BCA9BF987D4E0E3D75C9BBF6`; `src/db/database.ts` `65988894013E84A6DD58017882AB85B4F4664D9CB8627DD3EDF9B04377D70285`; `src/store/useTreeStore.ts` `49ACEEE25C849E3CA6DCA32739202479BADE769AF83B400ADA138E94E2B4E469`. No production database, export/download, API integration, authenticated enrollment or live resource authority was tested. Requirement counts and statuses are unchanged.

Access audit writer (supporting evidence; no requirement promotion): integrated commit `89a788f7125759e201b8dee07b1a04c2e21e3f9b` added `server/src/db/access-audit.ts` git blob `71e70aab90bcd9c292e8cfa2231b36a42a8d4065`, SHA-256 `65F42089E3EDF790829353816890235971B4D1FFD686FCCC823DCB9EBFD1897C`, and `server/functional-tests/AccessAuditWriterCheck.ts` git blob `6646a052afab8cec2a2794dd2057a05adcda49b8`, SHA-256 `9E6339E1941F750D5292CCB357AB03556A032D03A0DD4FF328E62E6344206E83`. Recorded outcome: strict scoped `tsc` with `skipLibCheck` Docker exit 0 and fixture PASS Docker exit 0 on image `sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2`; containers were absent after the run. Evidence locator (summary-linked owner checkpoint, not a raw run receipt): `.orchestration/ledger.md` at commit `75eab9f59f44b11c753aa5e9ce78d1a5b29e0430`, blob `01dce8d1c369541bbfa9107e0ad567ae9fd73f67`, SHA-256 `429BD1AA87FF796D279FCCE0C6C94DE5E5906B52B6C59F0F33BA90D7558A8B13`, heading `## Restarted integration hold (2026-12-03)`, entry for `89a788f7125759e201b8dee07b1a04c2e21e3f9b`. Scope is the isolated writer, visibility, and rollback fixture only; it does not establish route, startup, production database, or authority binding. No rerun.

Admin audit writer (supporting evidence; no requirement promotion): integrated commit `0bf3aea967ef68e426b18ec8cc125ea709e43270` added `server/src/db/access-admin-audit.ts` git blob `9fae6b39c7775b5ef50271b8d9c2925b3ef19d3e`, SHA-256 `7A4BB9CDE8EB0ABD55FDA4DF67B6DDCEEF398C52857D3299AA81DD4DB82FB556`, and `server/functional-tests/AccessAdminAuditWriterCheck.ts` git blob `c87a0eb1a5fc572e6eb45f05aec326dbde69377f`, SHA-256 `2879BE4AF49DCD386738D12E4059CF8A1A50BA0096F538B9D077467E0A45222C`; the prior `server/src/db/access-audit.ts` and `server/functional-tests/AccessAuditWriterCheck.ts` blobs remained `71e70aab90bcd9c292e8cfa2231b36a42a8d4065` and `6646a052afab8cec2a2794dd2057a05adcda49b8`. Recorded outcome preserves the earlier failure: initial `tsc` exited 2 and the fixture was unrun; the corrected scoped `tsc` and SQLite fixture then exited 0/PASS in pinned offline image `sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2`, with containers absent afterward. Evidence locator (summary-linked owner checkpoint, not a raw run receipt): `.orchestration/ledger.md` at commit `75eab9f59f44b11c753aa5e9ce78d1a5b29e0430`, blob `01dce8d1c369541bbfa9107e0ad567ae9fd73f67`, SHA-256 `429BD1AA87FF796D279FCCE0C6C94DE5E5906B52B6C59F0F33BA90D7558A8B13`, heading `## Restarted integration hold (2026-12-03)`, entry for `0bf3aea967ef68e426b18ec8cc125ea709e43270`. Scope is isolated admin audit writer validation and append behavior only; it does not establish route, OS mapping, production IDs/retention, or authority integration. No rerun.

Access authority mutation audit (supporting evidence; no requirement promotion): integrated commit `512528647d0ec1e1f0844677599ab4615880a526` changed `server/src/db/access-authority.ts` to git blob `9da7d28aea02258af45d1b63c68d4624a5e65ab7`, SHA-256 `9EA35F7D90DC1CFCABFB17BD8EAC9F36F18565BD2EB5072F13314427E7FA1F62`, and `server/functional-tests/AccessAuthorityCheck.ts` to git blob `f8351cdb11f5ea0dacad49b458eb6f57bd0b7329`, SHA-256 `3C91FCB1EB02B5CBE9E87468781B6D5B4331410E0867636AA72DFA81C4A1C587`; `server/src/db/access-admin-audit.ts` remained git blob `9fae6b39c7775b5ef50271b8d9c2925b3ef19d3e`. Recorded outcome: PASS 54 and runtime exit 0; emit success is inferred from command gating, not a separately captured emit exit. The exact named container/label was absent after the run and the container ID was not captured; the separate earlier preflight failure remains distinct. Evidence locator (summary-linked owner checkpoint, not a raw run receipt): `.orchestration/ledger.md` at commit `75eab9f59f44b11c753aa5e9ce78d1a5b29e0430`, blob `01dce8d1c369541bbfa9107e0ad567ae9fd73f67`, SHA-256 `429BD1AA87FF796D279FCCE0C6C94DE5E5906B52B6C59F0F33BA90D7558A8B13`, heading `## Restarted integration hold (2026-12-03)`, entry for `512528647d0ec1e1f0844677599ab4615880a526`. Scope is synthetic authority-mutation audit and atomicity evidence only; it does not establish real OS authority, route/startup binding, production database behavior, or ambiguous commit handling. No rerun.

Simulated post-COMMIT acknowledgment loss (supporting evidence; no requirement promotion): integrated commit `6ff427d64a2918b2e1d76966dfbf820221000b83` changed only `server/functional-tests/AccessAuthorityCheck.ts` from git blob `f8351cdb11f5ea0dacad49b458eb6f57bd0b7329` to git blob `e7d9e1b39d5f2f0655f3260c3b9ba199ba63de0b` (+82); `server/src/db/access-authority.ts` remained git blob `9da7d28aea02258af45d1b63c68d4624a5e65ab7` and `server/src/db/access-admin-audit.ts` remained git blob `9fae6b39c7775b5ef50271b8d9c2925b3ef19d3e`. Recorded outcome: PASS 76 synthetic assertions and runtime exit 0; strict emit success is inferred rather than a captured strict emit exit. The fixture simulates a lost COMMIT acknowledgment after a real COMMIT through a proxy; the observed result was status `unknown` with no credential value, while an independent observer saw the exact committed actor/credential/grant mutation and canonical audit event. Evidence locator (summary-linked owner checkpoint, not a raw run receipt): `.orchestration/ledger.md` at commit `75eab9f59f44b11c753aa5e9ce78d1a5b29e0430`, blob `01dce8d1c369541bbfa9107e0ad567ae9fd73f67`, SHA-256 `429BD1AA87FF796D279FCCE0C6C94DE5E5906B52B6C59F0F33BA90D7558A8B13`, heading `## Resume handoff (2026-12-03)`, entry for lost-ack fixture `c46f191de5d57ce4444ede427d88b6934c09fd7e` integrated as `6ff427d64a2918b2e1d76966dfbf820221000b83`. This is synthetic fixture evidence only; it does not prove driver/crash behavior, production commit ambiguity, route/startup binding, or recovery policy. Requirement counts and statuses are unchanged. No rerun.

### Integrated checkpoint evidence — 2026-12-03

- Dataset projection and digest checks (`df3d29e`, `900d204`) exercised canonical release and split identities on synthetic datasets. Approved dataset storage and training admission remain open.
- Sealed catalog (`8b7eb04`) had 66 passing SQLite metadata assertions before the recorded trailing-whitespace trim. Receipt stdout SHA-256 `931675DF68ACD18A5AEF2745DE38346EF4191DAB1B865C56784CA7C136B7A4EA`. The exact trimmed file was not rerun. Filesystem, retention and delivery integration remain open.
- Isolated restore (`fbaa21b`) passed synthetic fresh-generation and rejection cases before publication. Child stdout SHA-256 `C4BB235DC797280621849084D2E99336D666935166B47D417BBAF209AFBCA0DD`. Cleanup is operator-reported (tool chunk `647f54`). Private-stage and post-publication failure, crash and live restore remain unverified.
- Session framing and Last sync (`3666f53`, `53d9282`) passed offline consumer and store fixtures. Delayed control warnings (`0140759`) passed strict typecheck, bundle and the R5 isolated warning-only browser fixture. Browser receipt `AGENT_baobab-session-warning-r5/render-result.json` SHA-256 `A141AC2E4752C1B5878A7639BDCA72A5D01C284A040F6235F4A373F36FE7153D`. Earlier browser failures are retained. This evidence leaves rendered reconnect and live-backend behavior open.
- Evaluation guards (`723d70b`, `b6843fe`, `8e8f15b`, `1dbdef8`) passed scoped synthetic checks and the recorded no-emit check. The retained gBench r4 artifact checker (`248bbba`) checked saved descriptive inputs without running a new benchmark. Candidate comparison and actual training remain open.

### Additional bounded evidence through `1881017` — 2026-12-06

The following entries add implementation and fixture evidence only. They do not change requirement status, parent status, or FV/SEC acceptance.

- **Component boundary documentation:** `b95544e` changed `DESIGN-CONSTRAINTS.md` by two lines to clarify the worker boundary. This is documentation only; no worker execution or authoritative stop/attempt fence was established.
- **Training-job checkpoint guards:** `042c88b` updated `training-job-guards.check.ts` to cover four synthetic checkpoint-binding mismatches (blob `e067b4c96702d7439f7236a3ca1df0712de77855`). Worker-reported Bun exit was zero with empty output. The prior strict no-emit check predates this fixture change; no typecheck of the new blob is claimed.
- **Scope-policy evaluator:** `2ade521` updated the direct-scope fixture (blob `3ee0d7123253a8c01d683f41094380e786a84455`). The worker reported 16 synthetic passes (`7a41`, stdout SHA-256 prefix `4FF4DA63`); cleanup was reported separately. This does not verify authenticated authority or production grants.
- **Benchmark comparison proposal:** `00c2136` updated the comparator fixture (blob `c8625ccd23574ee4018705dbbc491b9dd051e1e1`) while the comparator remained `9bbc9aa4f5b333fac814d00974edd537862097dc`. Two synthetic dataset-scoring comparability negatives were added; the worker reported one Bun exit zero with empty output. No benchmark was run or recomputed, and no held-out provenance or qualification is established.
- **Cancelled-branch copy text (supporting rendered synthetic evidence; no requirement promotion):** at `9da812a`, `SessionCancelledCopyPanelCheck` reported exact `PASS` for empty, retained, and expired output. The offline receipt `FA515B1A82B98A9B69CEFDE5686C95F2452D9067E9ABFAF9092719D4D1D6ADCB` and rendered result `C:/Users/Akash/.traycer/epics/0887bc7c-c427-4510-a2c6-c04aa784edb2/scratch/cancelled-copy-direct-proof-r1/render-result.json` SHA-256 `A6D5D4089E64D420D344E4E055A4E83C474D9CB7CCAB49D4093BF648AC6F2C5E` are distinct. The rendered result records two listener ownership proofs and child/session/port cleanup. This uses synthetic transport only; it does not establish live server behavior, authorization, or full FV acceptance.
- **Worker command guard:** `794d04b` added a synthetic command-construction guard fixture for the existing worker transport draft. One in-memory Bun run was reported with exit zero and empty output. No TypeScript check, Python communication, authority, live worker, or stop-fence result is established.
- **Sealed-object catalog collision fixture:** `421dd45` updated `SealedObjectCatalogCheck.ts` (blob `64d8220db0d609d8e9f2b59885a9dd5f05fdca3b`); catalog source remained `95d722aa46a0d953471c0baa671491866713cf28`. The synthetic SQLite metadata fixture reported 74 passing assertions. Operator cleanup was reported separately. This does not establish production custody, filesystem durability, crash recovery, retention, or publication.
- **Stable-replay reconnect backoff:** `1881017` updated the panel and core replay fixture (fixture blob `81558958f6154019ca5d346bc1f139bab663c9f4`). Offline synthetic receipt `BD6AD65F` covers backoff reset after stable replay. No browser, TypeScript, live server, or end-to-end behavior is claimed.

## Owner-approved implementation directions

The following decisions were recorded on 2026-12-05. They guide the initial implementation scope. Mandatory requirements and verification counts remain unchanged. The Traycer Owner Decision Register preserves the approvals and links to affected work.

| Decision | Approved direction |
|---|---|
| OD-01 (A) Named principals and credential custody | Start local-only with one named custodian and current credential generation, expiry and revocation checks. This brings the protected-read work forward while leaving remote access off. |
| OD-02 (A) Sealed storage custody and recovery | Qualify one private Linux filesystem for the first deployment. Require all writers and recovery paths to honor durable staging intent and exact pins. Verify the filesystem contract before using real material. |
| OD-03 (B) Source rights, consent and withdrawal | Restrict the first slice to verified holders with no delegation. This narrows coverage and reduces the number of authority paths to verify. |
| OD-04 (B) Dataset publication and examination | Defer workspace examination and prepare receipt publishing first. Direct display of export manifests would disclose member and lineage details outside the minimal view. |
| OD-05 (A) Training admission transaction | Preserve the existing conditional preference for one transaction. Require named writers and a verified ordering for revocation before adopting it. Keep host reservation, dispatch and proof of stop separate. |
| OD-06 (A) Managed Windows runtime deployment | Retain the selected one-owner-per-host design and external endpoint default. Qualify a locally administered root and require manual reconciliation after an uncertain stop. |
| OD-07 (A) Reference stack and reinforcement qualification | Qualify the smallest authorized inference and supervised training sequence first. Keep reinforcement pending its own method, reward, model and host evidence. |
| OD-08 (A) Deployment approval, evaluation and rollback | Require independent held-out evidence and exact approved immutable adapter identity before activation. Keep the prior active generation pinned until the runtime confirms the new one. |
| OD-09 (A) Teacher authority and cycle transitions | Keep control leases separate from training-use consent and rights. Require a durable cycle revision and idempotent transition before autonomous operation. |
| OD-10 (A) Evidence archive custody | Start with the two receipts already scoped in the ticket. Verify bytes, digest and authorized access at the new locator before treating it as durable. |
| OD-11 (B) Redistribution and release scope | Defer distribution or narrow the proposed scope where rights or qualification evidence are missing. A scope decision does not close unverified requirements. |

The initial record-approval scope excludes delegation (OD-03). Prepare dataset receipts first and defer workspace examination (OD-04). OD-11 grants no distribution authority and selects no specific release subset.

Bounded updates after the preceding checkpoint (supporting implementation and verification evidence only; no requirement promotion):

- Training sequence shape: fixture `pi-baobab/functional-tests/training-config-preflight.check.ts` at `2ba9d93` adds zero, maximum-safe-integer, and first-unsafe-integer sequence-length cases. One pinned Bun pass was reported. This checks input shape, not supported trainer capacity or actual training.
- Operator target wording: `d8dd2c2` changes the capability report label from “Configured” to “Last requested” and clarifies that it is request metadata; actual endpoint/server/model identity and engine support remain UNKNOWN. The pinned Bun check reported 513 synthetic assertions. Actual runtime identity remains unverified.
- No-active-set cancel: `7136131` adds `context-system-prompt-check.mjs` assertions that `/baobab cancel` for unpaired and paired-without-set contexts makes no fetch/provider mutation and emits one informational notice. The retained terminal-set path was inspected in source only. Worker reports 523 synthetic assertions with receipt `33AAABC6…`; Main checked the receipt hash and PID absence. No live API, OS egress, or external cancellation was exercised.
- Dataset rights revision: `DatasetVersionContractCheck.ts` at `f72a5c3` adds a synthetic supplied-rights r2 versus stale-rights r1 contract case; producer remains `dataset-version.ts` blob `3adee44a3574fa7ac383bc0a250e628bfbce07ee`. Worker reports PASS42 and stdout prefix `63936E8A…`; cleanup is separately operator-reported. This does not establish live rights authority, persistence, training, withdrawal, retention, or holds.

These additions do not change SRS requirement totals or statuses, parent/FV/SEC dispositions, or the OD-10 blocker for the two scoped receipt archives.

Terminal zero-argument grammar check (supporting synthetic registered-command evidence only; no requirement promotion): the source and checker pins at `terminal-zero-argument-r1` tested `status`, `capture-context`, and `disable`. Extra arguments produce one warning and no fetch, snapshot, consent, projection, prompt, or provider mutation; valid mixed-case/whitespace `status` remains accepted. Result `C:/Users/Akash/.traycer/epics/0887bc7c-c427-4510-a2c6-c04aa784edb2/scratch/terminal-zero-argument-r1/run-result.json` SHA-256 `C3AD4F9244D8FE9A5823BADC4B1A62B625537FFDAA8B871055B80CB2FD7345E3` reports 560 assertions and exit 0; stdout SHA-256 `B0F6B7AC7ADABA5E2DBB86C4C66761E807C099A5D9A55A8445B6E19B132020FD`; stderr is empty. Main independently checked PID 40504 absent and the exact post-run input pins. Context-envelope was outside the changed scope. This is synthetic intercepted API evidence only; it does not verify a live route, external effects, or requirement completion.

Generation-fence fixture (supporting synthetic evidence; no FV or requirement promotion): at `a25fb94`, `CandidateFailureRecordStatusCheck.ts` blob `6f947655c24bd06a6d39915fe1b0b5ba7b7863a2` checks a retired generation-1 event returning `410 candidate_set_retired` while generation-2 streaming identity/state/counts/bytes remain unchanged. Runtime reports strict no-emit with `skipLibCheck` and fixture numeric exits 0, combined output empty, and same-daemon cleanup verified; no separate raw stream receipts were retained. The unchanged route blob is `04a129416c7cdd5eedb0f88460413eb1e857e447`. This does not establish real provider concurrency/capacity or FV-004/FV-010 completion.

Queued-branch cancellation continuity fixture (supporting synthetic API injection evidence only; no requirement promotion): at `4b09879`, `CandidateFailureRecordStatusCheck.ts` blob `746911544211b40cc4a14d137d1a6a11e4258dae` adds generation-3 queued cancellation while a sibling streams; the set remains active and accepts the sibling's exact next delta. Prior attempt `49ea497d` failed on a 410 replay caused by fixture ordering and remains a separate fixture failure. Terra reports strict no-emit (`skipLibCheck`) and app.inject numeric exits 0; receipt hashes `DDAC7A84…`, `0737B8E2…`, and `1E78ED20…` record phase/gate evidence, with separately captured empty streams and same-daemon cleanup. Synthetic only; no live generation, authority, or FV-004/FV-010 claim.

Audit correlation fixture (supporting synthetic evidence only; no requirement promotion): commit `ac8a9c2` changes `server/functional-tests/AccessAuditWriterCheck.ts` from blob `6646a052afab8cec2a2794dd2057a05adcda49b8` to `b7d3df25fa2d83ccbdffa4fb728655b9b70d06d0`; writer blob `71e70aab90bcd9c292e8cfa2231b36a42a8d4065` is unchanged. The fixture checks correlation-only canonical body conflict and preservation of the original row/body through an independent observer. R2 result SHA-256 `A1012DAE4B6FDF6F9D5850E52EDA896F95E5305DE9773981C53554DEF7EE86A3` reports numeric TypeScript and fixture exits 0; cleanup was verified on the same daemon for the owned resource. This is synthetic audit correlation evidence only; it does not establish SEC-011, route authorization, live effects, or qualification.

Duplicate source-entry ID check (supporting synthetic registered-command evidence only; no requirement promotion): at `ca6b69a`, the context checker rejects an exact duplicate source entry ID as incomplete/invalid payload and emits no JSON. Fixture blob `971177beff85eedda3e65fad95aba07dc50cd4a6`; raw scratch SHA-256 `D91F3523DAC1BEE64F2F297396222B7FC6038803E0DF09BB3A1BE53C9FB8A365`. Terra reports receipt prefix `44bf5ad0`, 563 JSON assertions, exit 0, and empty stderr; direct exit and matching input pins were verified. This does not establish live context capture, end-to-end delivery, or FV completion.

Manual reconnect expiry follow-up (supporting synthetic rendered evidence only; no requirement promotion): fixture commit `5a7c5b3` exercises an HTTP 410 during reconnect, clears synthetic store/DOM state, and starts no retry. R1 TS2367 typecheck failure (`F4604D8B…`, no build) remains distinct from R2 offline no-emit/build success (`14F28DDA…`) and R2 rendered synthetic browser PASS `89539F906F9DDAF0C730F7CD4084E2BF046E121376C6A0521CE025F4C13663FB`; the browser check used 756 CSS px and records session/process/port cleanup. This does not establish 401/403 handling, live server behavior, or full FV-003.

Teacher-example purpose isolation (supporting synthetic contract evidence; no requirement promotion): at `356478b`, the dataset fixture varies only rights purposes from `training` plus `teacher-example` to `teacher-example` only. The latter is rejected as exact `purpose-not-authorized` with no descriptor; the existing training-purpose positive case remains. Producer blob `3adee44a3574fa7ac383bc0a250e628bfbce07ee` is unchanged. Receipt `9F427E6548173DEBAD9C1D40FA72D3429EE4BDDBED69E8BF4B4D7F273A7BF082` reports PASS43 and six zero-exit phases with cleanup. This does not establish source rights, a live authority issuer, training authorization, or FV-046 acceptance.

Access missing-policy fixture (supporting synthetic evaluator evidence only; no requirement promotion): at `6939e80`, `accessDecision.fixture.ts` blob `bee9d3f24419ef001f97998773f19fec56812d6b` adds a null/missing policy input that returns exactly `{ status: 'invalid' }`; evaluator `4694862361e086a4e4995fd659deef1a43578ffc` is unchanged. Runtime reports Bun exit 0, marker PASS 11, and empty stderr; Main independently checked direct exit, PID absence, and input pins. This does not establish authenticated authority, route enforcement, dispatch, static typecheck, or FV-038 completion.

Scope catalog reopened-resolution check (supporting synthetic evidence only; no requirement promotion): at `5933fd4`, `ScopeCatalogSyntheticCheck.ts` changed from blob `e351e6c62c5b96089ef397e4c71ff6d621ec0e44` to `e76d45c754d920570547243a38cc4d1cccb541ce`. R4 result SHA-256 `8A9C05E12D11B9E0371F6C696A4D8E887137C9CDA6855591163C959F01525CFD` reports PASS and six zero-exit phases; same-daemon cleanup was separately reported. The reopened resolution/ambiguity/manual/stale cases are synthetic only and do not establish persisted catalog behavior, live authority, or FV-015/FV-016 completion.

Scope stale no-op rename check (supporting synthetic CAS evidence only; no requirement promotion): at `3ff4165`, `ScopeCatalogSyntheticCheck.ts` blob `e90da4186f900d2c7696541cdd055c9ec731cbeb` adds a case where renaming an already-current value using an old revision returns stale and leaves the catalog/revision intact. Receipt `755D9B4C8DEF81AD631BDAF4598675EA39E5F6A160AA0CD9E4D1494F6937742A` was rehashed and records six zero-exit phases/PASS. Stdout matches earlier `8d31`; this is a distinct result/input/runner. Cleanup is separately operator-reported. The CRLF raw fixture prefix `CB8B5AC9` was reviewer-matched to committed LF bytes. This is synthetic CAS behavior only, not live authority or FV-015/FV-016 completion.

Panel-close candidate-draft lifecycle check (supporting synthetic UI evidence only; no requirement promotion): at `3baee6b`, `LocalCandidateDraftPanelCheck.tsx` blob `4b9d4de51d9a0e0bbb7a1a2beec9b9aa85e98146` tests the exact Close callback, prior-revoke effect, cleared draft, and replacement. Offline receipt prefix `DFF5706A`; rendered synthetic PASS SHA-256 `01822A52A0E07DD149901089F15445AB51D08E54AA07481799BE755CE4C03669` used 756 CSS px and one navigation, with owned cleanup separately verified. Panel remained `beb8288f08475743a3e2f525626d4f3656571579`. No live lifecycle or durable custody behavior is established.

Tool-receipt reopen/replay fixture (supporting synthetic evidence only; no requirement promotion): at `98cea70`, `ToolReceiptSyntheticCheck.ts` blob `d4c5e2323201383a81c64d28ff76541043e462e6` checks that a dispatched replay after reopen is rejected while the original row and counters remain unchanged. Receipt prefix `942e1d0d` reports one exit 0 and the exact combined PASS marker; no separate stderr stream was captured. Full scoped Docker cleanup was reported. This does not establish real execution authority, power-loss durability, external tool effects, or FV-012 completion.

Dataset export receipt scope binding (supporting synthetic contract evidence only; no requirement promotion): at `0319aa4`, `ExportReceiptMatchCheck.ts` blob `37100e9a2cc8539324b2a04402d5c3bf6a5a319e` adds a supplied-rights scope-B positive and scope-A mismatch with other identity fields held constant; producer blob `47b3be5d912bb1e7475899d9b2b261dd4bc06c45` is unchanged. Receipt `700F150C843A37531343EE83C5E4921202BCD3F6246B0B0566FD95FB5561C2B7` reports six zero-exit phases and PASS; cleanup is separately owned. Tested CRLF bytes (SHA prefix `BCF05DFD`) map to committed LF SHA-256 `6D5CEF62A41B72CBC46D1928EE1219B1F73E88BEB20DBEAE83A18311A53E2BCC`, reviewer-verified. This does not establish an authority issuer, production admission, or delivery.

Adapter-selection blank-choice validation (supporting synthetic input-validation evidence only; no requirement promotion): at `679ea12`, `adapter-selection-conflict-guard.check.ts` blob `f7839a87cc64ae03e8a12267fbaf3c8f1d52d953` adds one assertion that an explicit blank choice is `invalid-input`, while an omitted choice with one candidate remains unambiguous. Helper `50c3a0b91912830903cecee48c89783be9fbc3b6` is unchanged. Worker reports Bun exit 0, empty streams, and matching pins. No production authority or selection-policy integration is established.

Malformed tool effect-class fixture (supporting synthetic evidence only; no requirement promotion): at `0ceb113`, `ToolReceiptSyntheticCheck.ts` blob `dbf2a141f7a0da505825920417e4e857154a1909` changes the request's effect class from approved `state-changing` to `read-only`. The pre-claim guard rejects it as `claim-rejected` with zero claim, consume, dispatch, and no receipt row. Receipt prefix `535d587a` reports one exit 0 and combined PASS; same-daemon cleanup was reported. This supports the `tool-run/foundation` pre-claim guard slice. The independent reopened SQLite replay rejection at `98cea70` (receipt prefix `942e1d0d`) remains evidence for `tool-run/companion`. No TypeScript check, real authority, external effect, power-loss behavior, or FV-012 completion is established.

Changed-branch approval mismatch fixture (supporting synthetic evaluator evidence only; no requirement promotion): `ToolPolicySyntheticCheck.ts` blob `e66fb2b4df74aefc83a633b56289505608ab91cc` adds a request bound to a different branch and confirms `approval-mismatch`; evaluator `src/tool-policy.ts` remains `4694862361e086a4e4995fd659deef1a43578ffc`. Terra reports receipt `6bda2679` with one Bun exit 0, exact PASS marker, empty stderr and direct exit. This covers only branch-mismatch denial in the isolated evaluator; it does not establish production authority, dispatch, or a TypeScript check.

Changed-argument digest mismatch fixture (supporting synthetic evaluator evidence only; no requirement promotion): at `3f618fe`, checker `ToolPolicySyntheticCheck.ts` blob `0a08ecd33ec34b538ad7d938ed8ed0a3a4d11ab6` adds an `argumentDigest` mismatch denial case; evaluator remains `4694862361e086a4e4995fd659deef1a43578ffc`. Runtime reports one Bun run with exit 0, exact stdout `PASS ToolPolicySyntheticCheck` plus newline, empty stderr, direct process exit, and verified pre/post pins. This is synthetic mismatch evidence only; it does not establish real authority, dispatch, or TypeScript checking.

Sealed-object catalog pre-settlement authorization guard (supporting synthetic evidence only; no requirement promotion): at `ce06204`, `SealedObjectCatalogCheck.ts` blob `be6d7de4429b2306f24d43699898911697e3769e` adds a denied observation case and confirms the settlement resolver is not called. Independent reviewer reports receipt `7c39` with PASS76 and cleanup verified; preserve the independently observed cleanup attribution. This is an observed-before-settlement denial case only, not proof of object custody, durability, settlement authority, or FV completion.

Candidate-draft focus-switch fixture (supporting synthetic UI evidence only; no requirement promotion): at `e43a99e`, `LocalCandidateDraftPanelCheck.tsx` blob `19922c59371b0d4d802c1e5a391f6926197d21d6` is the tested R2 content (raw SHA-256 `AE97A61AB64D481B2B2363F2C7E57E2C552389BE549E72D09E78C922FC9B48F3`); panel blob remains `15aa02883e529ac1d6b98e3cdbc6d3cdab713b0c`. Render receipt `6F41C7BBC3A08A892FC14E552A2CBA9AB4514F9F5501747D6811338766FA32CA` reports synthetic PASS at 1076 CSS px, one navigation, and cleanup. Keep the failed R1 fixture separate; this case does not establish rejected/live semantics or full acceptance.

Terminal status-mismatch handling (supporting synthetic registered-command evidence only; no requirement promotion): at `2d5da7d`, `extension.ts` blob `e6830320f9dadf9e6a969aebd01b6df9b70b1aab` and checker blob `e5e7458c76e383e01105022095ac8a214bb0dcbf` are integrated; context codec remains `49aa11915ca9206449afe3b98f8167b13f134846`. Receipt `39976418` reports PASS587 and stdout SHA-256 `942AE98A…`, empty stderr, direct PID exit, and verified pre/post pins. A mismatched synthetic context emits a fixed warning and null/unknown capability without API/provider/projection or pair mutation. This does not establish typechecking, live Pi behavior, or lifecycle reachability.

Completed-branch output-expiry follow-up (supporting synthetic rendered evidence only; no requirement promotion): at `7f8742c`, panel blob `15aa02883e529ac1d6b98e3cdbc6d3cdab713b0c` and fixture blob `99a0f583bbe707f128ec37b5deec5ec4657b28fa` check unexpired guidance and completed/expired output/copy/notice behavior. Its offline no-emit/build passed (`3182DD0C…`). Rendered synthetic browser PASS `A83B0FD40CD0E128044BD76233B1B2706CB791B1ED4C53B106C40C10AC5CDCFA` used 756 CSS px and one navigation; exact session/process/port cleanup is recorded. The separate reconnect-expired fixture retains its own R1 TS2367 failure (`F4604D8B…`), R2 offline no-emit/build (`14F28DDA…`), and rendered synthetic PASS (`89539F90…`) as recorded above. No live expiry or server behavior is established.

Transient reconnect recovery (supporting synthetic rendered evidence only; no requirement promotion): at `3acc3ff`, the replay fixture is blob `b7645782c32cf8e0061204e5199c023715d73277` and the panel remains `15aa02883e529ac1d6b98e3cdbc6d3cdab713b0c`. The original R1 preflight stopped on a malformed fixture Git-hash pin before Docker execution; it is not a failed Docker run. A correction sidecar (`0452B44F…`) fixed only the fixture Git hash. The corrected offline no-emit/build passed (`CA6A8C69…`), and rendered synthetic reconnect recovery passed at 1076 CSS px/one navigation (`1BC39133…`) with cleanup recorded. This does not establish live recovery, 401/403 behavior, or requirement completion.

Authenticated-denial canonical audit-body assertion (supporting synthetic writer evidence only; no requirement promotion): at `ae54be7`, `AccessAuditWriterCheck.ts` blob `7d8cd452595b8437829f2936b1ac620abc157425` adds an assertion that the supplied synthetic authenticated-denial fields produce one canonical body observed from the second connection; writer `access-audit.ts` remains `71e70aab90bcd9c292e8cfa2231b36a42a8d4065`. Receipt `E66F998CAE497A2FB9DC182B97A603698039E865F2FED49E2262400A73C3D45C` records TSC/TSX zero and the finalized run; cleanup entries were reported. This is synthetic supplied-field persistence only; it does not establish policy correctness, live authorization, SEC/FV completion, or production audit effects. Keep prior R9 failures distinct.

Evaluation baseline-NaN guard fixture (supporting synthetic input-validation evidence only; no requirement promotion): at `7d618c5`, `evaluation-acceptance-guard.check.ts` blob `ab4b8d634e2e9cfb28159489ae733d0acfcd0f22` adds a baseline `NaN` case that blocks as `correctness:incomparable`; helper `9d21d70591f72c83bbde8cf2280f1de30e18a3a1` is unchanged. Receipt `3D1FFA98F908620FAA441FA02C6857E0D627FCBCBFD024740CF013EE1E498712` records Bun exit 0, complete capture, direct exit, and PID absence. This does not verify actual criteria, provenance, or FV acceptance.

Required-primary criterion fixture (supporting synthetic input validation only; no requirement promotion): at `fbd8d3b`, checker blob `8012890b19bc50a6a166e892ef38c102ebaf6119` adds regression-only behavior where a criteria list lacking the primary criterion blocks as `criteria:primary-required`; helper `9d21d70591f72c83bbde8cf2280f1de30e18a3a1` is unchanged. Worker reports Bun exit 0, empty streams, normal exit, and matching pre/post pins. This does not establish actual criteria, provenance, or FV acceptance.

Training worker coalesced terminal fixture (supporting synthetic transport evidence only; no requirement promotion): at `4419f29`, `training-worker-coalesced-terminal.check.ts` blob `584326e3e2a31d9a2dea824842c628e987c078b5` is pinned to transport `0aa701df4d23ff49d8a127c5e05847b375d18d0a` and protocol `49cc146a13b9754a3d02438ad822e6d089bdba42`. Worker reports one Bun exit 0 with empty stdout/stderr: valid controls pass, while a completed-plus-progress coalesced batch rejects as a whole and invalidity stays sticky. This is synthetic batch-validation evidence only; it does not establish a Python worker, training, or qualification.

Training worker stale-attempt fixture (supporting synthetic transport evidence only; no requirement promotion): at `7e24923`, `training-worker-stale-attempt.check.ts` blob `4a191004af80e05e372e06c021e34001462d1c8c` is pinned to transport `0aa701df4d23ff49d8a127c5e05847b375d18d0a` and protocol `49cc146a13b9754a3d02438ad822e6d089bdba42`. Worker reports one Bun run, exit 0, empty streams, normal exit, and matching pins. An old-attempt completion is ignored without advancing sequence; current progress is accepted at that same sequence in a synthetic running session. No spawned worker, live training, or qualification is established.

Explicit-missing evaluation metric fixture (supporting synthetic input-validation evidence only; no requirement promotion): at `a1be30b`, `evaluation-acceptance-guard.check.ts` blob `3d7c92b6e54587a4dbd23e939d78029b7210628b` adds one case where a present candidate metric with `status: 'missing'` and `value: null` blocks the gate as `correctness:missing`; helper `9d21d70591f72c83bbde8cf2280f1de30e18a3a1` is unchanged. Worker reports Bun exit 0, empty complete streams, normal termination, and matching pre/post pins. This is synthetic input-validation evidence only; it does not establish actual criteria, provenance, evaluation acceptance, or FV completion.

Restore row-mismatch rejection fixture (supporting synthetic restore evidence only; no requirement promotion): at `c6be24d`, `IsolatedRestoreSyntheticCheck.ts` blob `4e30b0b63cc0058cb73fd08aac4ebca34853b77a` adds a valid trusted-manifest case whose independently pinned database row timestamp conflicts; it is rejected before staging as `row-mismatch` while the source manifest, database, blobs, and destination sentinel remain byte-exact and no destination entry is added, with the original positive control preserved. Restore module `77f44fdd25d482105ce7822c6e04edadac7fbec9` is unchanged. Main verified the retained result `FFD205956FA4BB6754075DD47830C50518885922670B391AC5AB70A47662890C` with all six zero phases, pass, post-publish pins, and absence checks. This is synthetic trusted-manifest validation only; it does not establish real recovery, custody, durability, or FV completion.

Stale-focus replay rejection fixture (supporting synthetic replay evidence only; no requirement promotion): at `b5a45b5`, `SessionReplayCoreCheck.mjs` blob `0adc3e0285f0a48778a49886c3b346798bd0e158` adds synthetic stale-focus reject/unreject cases with a reused branch ID; panel `15aa02883e529ac1d6b98e3cdbc6d3cdab713b0c` and store `35bfe865d1092224df1bfb3622f53488f1aeeffb` are unchanged. Receipt `E2B67E21E9117E2D536F85E02BE1F1C1F0EA0624A9132E0613A34E4A9AA938B3` records checker exit 0, the marker, exact cleanup, and matching pins. The earlier R1 created-only and R2 endpoint-preflight NOT_RUN results remain distinct. This is synthetic replay evidence only; it does not establish live authority, BranchRevision behavior, or FV completion.

Candidate output-limit rejection fixture (supporting synthetic API-injection evidence only; no requirement promotion): at `04fac5f`, `CandidateFailureRecordStatusCheck.ts` blob `4200e86553afa98dc7816578cf65121a08793c23` adds a separate pairing that keeps the cap case independent of generations 1–3; an 8193-byte delta is rejected with HTTP 413 `candidate_branch_output_limit` and an exact `output_limit` FailureRecord (attempt 1, retryable false, terminalReason `no_automatic_retry`), while retained bytes, the queued sibling, and generations 1–3 remain intact. Route `04a129416c7cdd5eedb0f88460413eb1e857e447` is unchanged. Gate files under `verify-40ffd99…` matched the recorded hashes `9CDFF54D…`, `3C75A765…`, and `58EF1A1E…` with four empty streams; worker report `dfa26213` records compile and fixture zero and same-daemon absence. This is synthetic output-cap evidence only; it does not establish real provider concurrency, capacity, or FV-004/FV-010 completion.

Dataset revision grouping rejection fixture (supporting synthetic dataset-contract evidence only; no requirement promotion): at `1a69f20`, `DatasetVersionContractCheck.ts` blob `f25152fe443193ef573ab1533b77bab8760bc33b` adds a case where the same record's two exact revisions are ready on the same split/explicit group, and changing only the second group denies `record-crosses-splits` with no descriptor; producer `3adee44a3574fa7ac383bc0a250e628bfbce07ee` is unchanged. Retained receipt `F80A859A931A268FBB44CE3745B7EC82DD3CD9530AA166F316F1048B00937C82` reports PASS48 and six zero phases; exact same-daemon cleanup was reported separately. The reviewer verified the tested LF raw `253C14B7…` as a direct byte match. This is synthetic supplied-fact evidence only; it does not establish real dataset rights, ancestry, persistence, or FV completion.

Queued-start admission rejection fixture (supporting synthetic API-injection evidence only; no requirement promotion): at `fbdd28b`, `CandidateFailureRecordStatusCheck.ts` blob `ea41e2eabf4c1a580e1126c935420c7a9bbe6020` adds assertions that an otherwise valid start of a queued branch is blocked with HTTP 409 `candidate_branch_cannot_start` while the sibling streams and the full status remain unchanged; the prior cancel, delta, and output-limit cases are preserved. Route `04a129416c7cdd5eedb0f88460413eb1e857e447` is unchanged. Separate empty captures and saved gate hashes `0FF4403E…`, `A53300E6…`, and `E7ACF67A…` were verified; worker report `95214ffb` records compile and fixture zero with exact same-daemon cleanup. This is synthetic admission-blocking evidence only; it does not establish a live grant, provider behavior, or FV completion.

Missing-template preflight failure fixture (supporting synthetic preflight evidence only; no requirement promotion): at `fd3f060`, `PiCandidatePreflightOnlyCheck.ps1` blob `d531b5f6b041d87e33d0c26620a7087b2c58d304` adds a case where a reviewed generic base-text template file that is missing or unreadable fails preflight with the expected message; runner `PiCandidateBoundary.ps1` `15581f0e95a8f7f0493b800858d2301835f76f16` and helper `ReferenceInputPreflight.ps1` `b3800db347dbf561c40bf3c6e48c31bcb3710ed2` are unchanged. Saved `verify-8193cf6c…/outer-result.json` SHA-256 `975A281DA3510C68B587276BF253B5EC315F4BE0E10034F6A6F3B1D8B7EA9C2D` reports exit 0, handle exited, matching pins, legacy success text listing original cases only, empty stderr and outer-temp; the appended child refusal/exit 1 and absent runner temp/evidence are covered by the harness. The outer profile retains AppData, observed and untouched; no full scratch cleanup is claimed and its contents were not inspected. This is synthetic preflight evidence only; the tokenizer owner gate remains and no actual runtime/model behavior is established.

Dual-baseline evaluation failure fixture (supporting synthetic input-validation evidence only; no requirement promotion): at `7338450`, `evaluation-acceptance-guard.check.ts` blob `e9d88d054d4b88a8136d55bc9d49cd56f856bcfd` adds one cross-baseline case whose exact blocked reasons are `base-model:correctness:missing` and `approved-adapter:general-correctness:regression`, with no comparisons; helper `9d21d70591f72c83bbde8cf2280f1de30e18a3a1` is unchanged. Worker-reported via Learning Terra `7383c993-bfc4-4472-9313-975c11dede29` A2A `61882d39-6299-4fdd-8cdf-0c3c67c5a24a`: one 30s bounded Bun invocation exit 0, no signal, no timeout/output cap, full empty streams, normal termination, and matching pre/post pins. This is synthetic input-validation evidence only; it does not establish actual criteria, provenance, evaluation acceptance, or FV completion.

Delimiter-ambiguous dataset tuple fixture (supporting synthetic pure-producer evidence only; no requirement promotion): at `9a78545`, `DatasetVersionContractCheck.ts` blob `f5358995e8e4688333b462dd4d4d170430dc348c` adds a case where distinct colon-bearing record/revision tuples (`record:a`/`r1` and `record`/`a:r1`) are both retained separately as ordered exact member tuples, while the existing exact duplicate control is preserved; producer `3adee44a3574fa7ac383bc0a250e628bfbce07ee` is unchanged. Main read the exact PASS50/six-zero-phase marker bytes and rehashed receipt `B6B314E5A69BA1CEB209D442444962EBF677B3A354BB9895357438080ABB8196`, stdout `1677FA9214F6755FE4285A37859775E854648E2F7E33991F219DA516C4603CD4`, and empty stderr; Terra independently reported exact name/run/owner absence bracketed by the pinned daemon. This is synthetic pure-producer evidence only; it does not establish real dataset rights, ancestry, persistence, or FV completion.

Undeclared extra restore blob fixture (supporting synthetic closed-directory rejection evidence only; no requirement promotion): at `85af933aa6dd43da60a41ff56a08c027db8a6ac5`, `IsolatedRestoreSyntheticCheck.ts` blob `677d717b35c833a77c3b6d1c80e780e67013b23b` adds a case where an unlisted artifact entry in a closed package directory is rejected before staging (`unexpected-package-entry`) with the manifest, source DB, declared blobs, unlisted fixture file, and destination sentinel all preserved byte-exact and no destination entry or stage created; module `77f44fdd25d482105ce7822c6e04edadac7fbec9` is unchanged and the existing positive control is preserved. Main read the exact PASS IsolatedRestoreSyntheticCheck/six-zero-phase marker bytes and rehashed receipt `E7C37223F3415AD1182FDC86A5CB719770A975D23B73E898BFB8BFCB7DB2FC5D`, raw stdout `A4B3B1CBD88C41A4ABB7003B9494B888A9E8648DD35252793A8FFF2B08F9C9BC`, and empty stderr at `scratch/restore-extra-blob-run-74a74e1e41a445d8969affca06c5766d`; capture gates, postpins, and cleanup verified by Assurance. This is synthetic closed-directory rejection and preservation evidence only; it does not establish real restore, FV, live, or custody behavior.

Candidate model identity binding fixture: at `4d6f3d9`, `CandidateFailureRecordStatusCheck.ts` blob `be02de2f75437b1009a89955d74ccc619443e635` verifies that a change to `modelId` alone returns HTTP 409 (`candidate_set_identity_mismatch`) and leaves the full candidate status unchanged. The same sequence-2 delta with the original model ID succeeds. The route is unchanged at `04a129416c7cdd5eedb0f88460413eb1e857e447`. Runtime Terra reported exit 0 for the strict typecheck and fixture, followed by exact container absence on the pinned daemon. Main verified the three saved gate hashes (prefixes `3426505E`, `105FF8C8`, `123336D8`) and four separate empty captures in `verify-1b9eb84a26a84f7891720ec53f8cfe46`. Evidence covers synthetic candidate event handling only.

Mounted replacement draft fixture: at `e193459`, `LocalCandidateDraftPanelCheck.tsx` blob `1ad9f665a1d9b673d52f97f96713638eb1fa4e7d` verifies that wrong-set and stale-generation replays leave the replacement draft intact and that the matching replay is accepted. The production panel and store are unchanged. The final offline receipt `FC9208423331475E05E4A04BDB33BC560B625522DA8A8794A4A0A4B9C26CBC1E` was journaled after each phase and records zero exits for typecheck and build. Render receipt `138D7987CB91B3328C4885DBA4F17530988AABD640A20BEE3037C3BD6BE39D35` records `PASS StaleDraftResponseCheck` after 644 ms and zero listeners on port 5191. Interactive reported one isolated loopback navigation and browser and process cleanup. Evidence covers the synthetic mounted replay only.

### Work-plan evidence cross-reference

The work-plan tickets below remain in progress. These synthetic checks support the listed behaviors. Requirement and functional verification statuses reflect their separate acceptance criteria.

| Work-plan ticket | Fixture commit | SRS evidence commit | Verified synthetic behavior |
|---|---|---|---|
| `eval/companion` | `7338450` | `de4e219` | Dual-baseline failure reporting |
| `datasets/foundation` | `9a78545` | `826ece9` | Distinct dataset record/revision tuples |
| `recovery/companion` | `85af933` | `6675635` | Rejection of an undeclared restore blob |
| `generate/foundation` | `4d6f3d9` | `bfdca0a` | Candidate model identity matching |
| `graph-ui/companion` | `e193459` | `68bbe7d` | Mounted replacement draft preservation during stale replay |

# 22. Implementation and Maintenance Constraints

**MNT-001 — Requirement-driven implementation**

Each significant implementation change shall satisfy an applicable requirement or correct a verified defect.

**MNT-002 — Semantic naming**

Source names shall describe technical responsibilities.

The project shall not derive source names from requirement identifiers, milestones, or planning identifiers.

**MNT-003 — Existing implementation reuse**

The project shall examine existing functions before it adds replacement functions.

**MNT-004 — Shared behavior**

The project shall implement common behavior at the applicable shared source.

**MNT-005 — Dependency control**

The project shall not add dependencies when existing dependencies satisfy the requirement.

**MNT-006 — Unnecessary abstraction**

The project shall not add abstractions without a current technical requirement.

**MNT-007 — Defect correction**

The project shall correct the source of a defect rather than conceal its observable effects.

**MNT-008 — Correctness preservation**

Simplification shall not remove required validation, security, error handling, or data protection.

**MNT-009 — Verification independence**

Implementation changes shall not modify acceptance criteria to conceal defects.

**MNT-010 — Compatibility changes**

The project shall document changes that affect existing supported interfaces or persistent data.

**MNT-011 — Obsolete source**

The project shall remove obsolete source when its removal does not violate compatibility requirements.

**MNT-012 — Transparent reporting**

The project shall report implementation failures, verification gaps, and unresolved requirements.


Evidence reconciliation addendum (2026-12-04; supporting evidence only; no requirement or FV status promotion):

- Session stream framing, feature checkpoint 80bcded5f2b5d7365b751c186c6f2a703fcbfc5d: pi-baobab/functional-tests/SessionStreamFramingCheck.mjs blob 2fca92027ae7b0b44398686aabcf2448d872da86. Receipt SHA-256 5E14D3D141C193962E8B01B35A492FE9C46A4106B02CF06CFDBB75F903FFD88E records synthetic valid-frame PASS in 3.415 seconds; scope is coalesced frames and Unicode-split ordered callbacks. Cleanup is operator-reported. No live transport/store/stop claim.
- Tool receipt fixture, ffb069aac0f58c43ead4974ec18aa99ca60025b5: server/functional-tests/ToolReceiptSyntheticCheck.ts blob fc13808169aa52c3b8f5f3cd6f53e913d14c403d. Receipt SHA-256 AD42149BA8280DEAB3AA22294E4FCD8F327FFD6F7C672C7F9C29204897F28707 records strict no-emit and Bun PASS for synthetic in-process POST/GET. No durable receipt, current authorization, crash reconciliation, or actual external effects.
- Portable context capture, 186b7850973249e299439ee2d0d121120f1cc3d2: pi-baobab/functional-tests/context-system-prompt-check.mjs blob 58092ed76f7b2227a286aeaca314c2e9fbc04956. Receipt SHA-256 4C432390D248BC1FB300C1EE3CC994EE8FE8E4BAFD7607E2DEDFCD94AF6E7957 records 446 assertions PASS against portable synthetic capture only; no live context-delivery or provenance claim.
- Local sealed-object fixture, a97c11b7cef25e7f10fb401003e4c3311bc16e92: server/functional-tests/LocalSealedObjectCheck.ts blob 2bc22f41c027f6295ab12ee97dc67b5a80d65e2d. PASS stdout SHA-256 7BA56D2E0C289C0B3204CAA02A26ED85DFB47F86BEE57AE5F93CF143D3F2B15B. One CRLF-to-LF fixture normalization was reported; cleanup is a separate operator report. Synthetic Linux tmpfs only; no production custody/durability proof.
- Prepared sealed-pair fixture, 36d9b757c69dc9f372cebcc2c35438e795826626: server/functional-tests/PreparedSealedPairCheck.ts blob 2a26fd6864ef0521dc4cf376adcb30985c295025. PASS stdout SHA-256 44B8F8484BB6E6196D0322D94C6ABD15B79F108148F9A442B2F1FD330DD477E6 for synthetic disposable no-mutation custody only; cleanup operator-reported. No production pin/custody/durability guarantee.

These independently scoped receipts do not establish live, production, crash, authorization, FV, or full acceptance behavior. Requirement counts and statuses are unchanged. Historical documentation removed at 0fa65805b9cd3a3ce587e58686d2c3f3d1a6b5d6 stays archived/referenced at pinned revisions; deleted files are not restored.

Additional qualified evidence (2026-12-05; supporting only, no requirement/FV promotion):

- Snapshot source: feature commit ab5a535ccfb5cd1103b169a6862afa9bfa637cc1 added pi-baobab/functional-tests/UnslothSnapshotSyntheticCheck.py blob e85ae7e76fd598b6748bd67843cff40ebd5c7d57. It is a stdlib-only synthetic snapshot checker for allowlisted entries and fixed digests, with unexpected/missing/mismatched-entry rejection and a dummy-GGUF no-open assertion. An approved ordinary Python run was reported exit 0 with empty stdout/stderr; Main independently verified fixture repins and the temporary root was empty and retained. No standalone receipt is preserved, so classify this as reported execution rather than raw-receipt-verified evidence. It is separate from the JobAdmissionOrderingSyntheticCheck run below.
- Ordering run: scratch/train-jobs-admission-ordering-43e068cb/result-r1.json SHA-256 23053937ED5581E57AE2ED35101BB6CA6C7DD9A602AB1385F4663847BABF9043 records one offline synthetic run with inner/outer exit 0 and complete empty capture. Main verified the named-pipe daemon and selector-absence checks; cleanup is operator-reported. Scope is the synthetic same-store admission-ordering fixture only, not production rights, audit, cross-store atomicity, crash recovery or runtime admission.
- Feedback revision store: feature commit f516ad4779aeab993f470c1dd16c438ff3654afa, source server/src/db/feedback-revisions.ts blob f53d11e7b1691fbe13e94b2257c430ba1daf1c10 and check server/functional-tests/FeedbackRevisionStoreCheck.ts blob e15900a5fa0987a568b711dd27eb11840c42ffaa. Offline 21d8 child stdout SHA-256 prefix 21B2ECCB reports six zero-exit phases/PASS; cleanup is separately operator-reported. Synthetic injected-authority append/CAS/rollback/reopen only; no production rights/audit/settlement or FV-013.
- Feedback replacement-revision fixture: at feature commit `84fb030`, `FeedbackRevisionStoreCheck.ts` changes from `a78a11b157ae261c874a36bfabca9df868965bd6` to `7e9ad0323c0a085f9895d3098d2745d7e0264495`; store `f53d11e7b1691fbe13e94b2257c430ba1daf1c10` and projector `ccc11600abc9ee4ace86b2dca2cc5b51ba10ec67` remain unchanged. Evidence keeps the earlier `6e41` prelaunch pin stop distinct from the `94c2` PASS. Receipt `A8BEE429201AA0088FAF0FF8F21889B8EF5DF4E3BC4D519A368984A46BC4C552` reports six zero-exit phases; cleanup is separately operator-reported. The tested CRLF fixture raw hash prefix `BB5D8742` was reviewer-matched to the normalized committed LF bytes. Scope is synthetic replacement of a subject with rejection of the original head without writes, plus genesis and preserved original history. No production authority or FV-013 claim.
- Fault classification: feature fixture update 1f09b342848d30dc81a7d144cbe4f2b0d64061c6, CandidateFailureRecordStatusCheck.ts blob 5bf75186f6e334a6b1173e4b67283dd733ba80bf, route blob cdde3d585aad00ed511254291c47f0e4265d4ecd. Main reports strict TSC with skipLibCheck and synthetic fixture exit 0 with empty output streams; cleanup is operator-reported and Main independently verified daemon/task-ID absence. It asserts deterministic classification for a synthetic branch_timeout with no partial output; no actual timeout, retained real output, or FV pass.
- Context target reset: feature commit 8d002c5d283721f25a1cc8445f96e7d4b0283122, checker blob 5bf899e873ebb233bec5aadaefcbc056a2164546; scratch raw SHA-256 ADF8979D7DE7116C3C1F20400A49EDC483253BB2116627F0E0BB2941A35C0B86. Receipt SHA-256 prefix 3BACF853 records 513 synthetic assertions, exit 0, empty stderr. A provider-in-use branch displayed configured target; malformed input cleared it. Runtime identity/support remain unknown; no fetch, provider mutation, or model call. This portable scratch result is distinct from the external R12 target-reset check.
- Lease renewal: feature commit af5bf0fabadec5ba561a6cfe166f7d203ec97229, SessionReplayPanelCheck.tsx blob 16e7043a7650e119ea5d731b1cfca426302766d9, panel blob 2a0ef7212f877a9c75a9a93468c5697573ec6b00. R1 B41D09CD is not-run; offline check 134A674A passed; R2 EC969068 is a synthetic browser PASS with cleanup. The synthetic mode keeps stream connection/snapshot state separate from transient heartbeat warning/recovery and ignores an old heartbeat response after pairing replacement. No live lease expiry/revocation, server behavior, or full FV-003 is established.
- Operator timeout UI: synthetic intercepted BranchTimeoutPanelCheck receipt C:/Users/Akash/.codex/evidence/AGENT_baobab-operator-branch-timeout-r1/render-result.json SHA-256 EA6364E86FB5BF3B86EC139823E797DE84F803CAFDCF3792AF65C36375A2E001. The exact timeout alert appeared, partial text remained, and completed-only actions were absent. Main independently verified the receipt and listed PID/port absence; worker-reported ownership/closures are separate, and the receipt shows an empty browser-session list. This is UI substitute evidence, distinct from Faults route evidence; no live timeout effect, retry, or FV pass.

These records preserve their separate outcomes and scopes. SRS requirement counts/statuses are unchanged.
# 23. Development Sequence

The development sequence establishes delivery priorities. It does not define implementation names.

## 23.1 Foundation

Establish the application structure and Pi integration.

Status: In progress. API and app builds passed. The actual Pi 1.6.1 RPC/API runner passed with synthetic session data. Browser checks confirmed landing access, connection, revoke, and fresh reauthorization. Browser transport reconnect and expiry remain unverified.

The reconnect panel now waits for an equivalent current SSE snapshot or a newer full snapshot before it reports connected or admits candidate replay. The offline `SessionReplayCoreCheck.mjs` run passed six callback and store cases across four synthetic streams, including stale replay, replacement, and a synthetic authorization-expiry response. The pinned-image offline app-config typecheck exited 0 with the panel and TSX fixture included, strict mode enabled, and `skipLibCheck` retained. The rendered fixture's first attempt stopped at image preflight with zero browser cases. Rendered synthetic intercepted reconnect and local pairing-retirement fixtures later passed; live Pi/backend reconnect, real lease-expiry timing, server revocation, and full FV-003 remain unverified. See historical `3956454:assurance-notes/verification-foundation-trace.md` for the reconnect receipt; retirement receipt AGENT_baobab-session-retirement-r1/render-result.json SHA-256 8B29A8F01B31A5803874F21AA3DA7D289DAB683444840B2A57A7E2C40701A232 covers the intercepted retirement fixture at 8b1d032. Requirement statuses remain unchanged.

The Unsloth import/device check confirmed callable imports and two CUDA devices. It did not load the Gemma model or verify training compatibility. Section 21.4 records the r1 launcher failure and r2 result.

Required results:

- Installable Pi extension.
- Functional Baobab communication.
- Session synchronization.
- Documented component boundaries.
- Initial functional verification.
- Verification of the installed Pi, Unsloth, and llama.cpp tools.
- Identification of the local Gemma 2B model files.
- Verification of the local gBench checkout and its llama.cpp endpoint compatibility.

Traceability: This boundary addresses applicable portions of ARC-001 through ARC-021 and PI-001 through PI-011. It does not complete requirements that need later training, Python integration, or recovery behavior. Use shared scenarios FV-001, FV-002, FV-003, and FV-042. Use only the foundation checks in FV-049 and FV-050 for local tool and endpoint compatibility. Section 21.3 maps the full verification groups. Section 23.7 retains full initial-integration acceptance, including FV-049 through FV-051.

## 23.2 Interactive reasoning

Establish reasoning control with the installed llama.cpp engine and the local reference model.

Required results:

- Multiple reasoning branches.
- Partial generation.
- Reasoning comparison.
- Manual correction.
- Reasoning continuation.
- Tool authorization.
- Inference capability identification.
- Independent teacher interface and control transfer.

Status: Section 23.2 remains In Progress. The implementation supports sequential one-or-two-branch candidate sets, per-branch cancellation, whole-set Stop all, and Revoke. Completed, non-expired branches retain one-branch focus and independent rejection/Undo without changing original text, wire sequence, generation state, or Pi state. The existing /baobab status report keeps adapter exposure separate from engine support; actual endpoint/server/model identity and engine support remain UNKNOWN. The prior projection-only /baobab capture-context source revision passed a 201-assertion dynamic synthetic codec/registered-command check and a strict two-file source typecheck. The current source revision adds a separately disclosed active-tool inventory read: Pi getAllTools() materializes every configured definition and source metadata (including inactive, hidden, deferred, and codemode tools) before Baobab reads configured names and filters with getActiveTools(). Only bounded active definitions are normalized and serialized into the result. Pi materializes sourceInfo and inactive definitions in command memory as part of the consented getAllTools() call; those fields are excluded from the serialized result. This revision passed 363 synthetic assertions and strict two-file source-only typecheck with --skipLibCheck; neither check exercised a real Pi inventory. The prior revision requested one-use full public-projection access consent, checked idle/identity before and after the dialog, preserved native summary roles and extension-local capture ordinal provenance, and discarded command-local output after fixed counts/status. The v3 source implementation versions that access scope to disclose full configured-tool materialization before active filtering, retains only normalized active definitions, and discards the result after counts/status. Unsupported projected content or inconsistent active-tool inventory fails the whole capture. That v3 inventory revision passed the 363-assertion checker and strict two-file source typecheck described in 21.4. A subsequent v4 source-only change reads `ctx.getSystemPrompt()` after the same consent and fresh identity/idle check, serializes it separately from stored projection system messages, and leaves provider-prompt coverage unknown. The v4 prompt-inclusive source passed the R3 synthetic checker and strict two-file source typecheck above; no live session prompt was read and final provider-prompt coverage remains unknown. These checks do not verify a live Pi session, actual UI dialog, complete applicable context, provider transforms/final request, endpoint identity, generation, persistence, or writeback. Typecheck used --skipLibCheck. The panel-local candidate-output draft copy is implemented and transient; it is not used for inference. The earlier five rendered-fixture attempts remained inconclusive with zero accepted UI cases; responsive 390px/1280px checks are NOT RUN (see 21.4). Its bounded checker, typecheck, and Vite bundle evidence are recorded in section 21.4. A later intercepted synthetic-transport Discard render passed within the narrow scope recorded in section 21.4; live Pi/API/model behavior remains unverified. PI-004, INF-003/004, and full section 23.2 remain incomplete; counts are unchanged.

A separate bounded attempt 7 ran the cached Pi 1.6.1 direct Bun entry against synthetic JSONL through a task-owned route-limited loopback fixture. Scripted consent RPC and the two fixture scenarios passed with the counters and limits recorded in section 21.4. It did not exercise visible human consent UI, the two-branch candidate panel, model inference, full applicable context, provider final payload, persistence, or writeback. This result does not satisfy the remaining 23.2 Required Results and does not promote requirement status.

The proposed capture uses a one-use 60-second confirmation bound to destination, pair/session/epoch, source leaf, an extension-local capture ordinal, and adapter interface revision. The existing bridge snapshot sequence is checked only as a freshness prerequisite; it is not presented as the projection's native revision. The public projection accessor is not called before consent; the handler rechecks the same pair, `ctx.isIdle()`, session identity, operation revision, and abort state after the dialog and aborts on observed session/context/provider lifecycle events. Projection source-entry IDs and entry/message/content-block positions are preserved as adapter provenance. Branch and compaction summaries retain their actual SDK roles and summary fields without invented content indexes. Applicable-context coverage and target generation readiness remain unknown. This does not authorize persistence, network transmission, candidate generation, Pi writeback, tool execution, or reuse of the grant.

Earlier API/app compiler and strict Pi source-only checks passed for their recorded source revisions; the full installed dependency declaration check still has diagnostics as documented above. The later app-only build after parser correction passed at its own pinned source revision. The phase-one app build also passed at the five held source pins. ControlsOnly, SyntheticStreamingOnly, the parser consumer, the exact-byte R4 store check, and the rendered review-controls UI check each have separate bounded scopes. The parser consumer and UI check used intercepted synthetic client responses; neither contacted the API/server or Pi. The UI result is synthetic client UI evidence, not server/Pi/model integration. None establishes full FV-002 or section 23.2 acceptance.

The R23 synthetic UI flow passed actual Branch 1 Cancel, Branch 2 completion, and output retention. Sibling streaming was observed by the store subscription only; the DOM sampler and cell poll did not observe it. The R24-r2 synthetic UI flow passed actual Stop all with both branches cancelled, one active provider request aborted, and no queued-branch request; actual Revoke cleared snapshot markers and candidate state and changed connection state to revoked. R24 observed Branch 1 streaming in its UI trace, not sibling streaming. R22-r2 unknown_notification and all earlier runner/UI failures remain preserved in section 21.4.

The covered synthetic tests exercise set sequencing, one-active/one-queued cancellation, byte/event/token bounds, expiry/cleanup, and selected Revoke paths. They do not prove real llama.cpp cancellation, full Pi context/PI-004, model quality, full FV-002, or complete section 23.2. These synthetic results did not promote any requirements. Section 21.1 gives the current counts.

Review focus and per-branch rejection are implemented for completed, non-expired branches. At most one branch may be focused at a time; a new set starts unfocused. Rejection is independent and changes only through its explicit Reject/Undo control. Focus, rejection, and same-set replay preserve original branch text and wire sequence. Metadata is scoped to pair/session/epoch/set identity/generation/branch and clears on replacement, invalidation, output expiry, revoke, or panel close/store lifetime end. It is in-memory only and does not add API/Pi writeback, inference modification, approval, continuation, checkpoints, or tool permission changes. A separate panel-local candidate-output draft is implemented in one component-memory slot. The original branch output remains read-only. Opening, editing, keeping, discarding, and rendering recheck current source identity and the idle snapshot. The useLayoutEffect store subscription synchronously clears localCandidateDraftRef.current and schedules a React view-state update on the first nonmatching transition; this does not claim a synchronous visible render or paint. Render and action handlers independently recheck current identity; the first invalid transition clears the ref, so A→invalid→A cannot restore an old copy. Input over 65,536 UTF-8 bytes is rejected rather than truncated; blank and unchanged text cannot be kept; accepted text is not trimmed or normalized. The copy clears on source/snapshot/set/pair change, expiry, revoke, and panel close/unmount; it neither extends candidate-set retention nor reaches model/API/Pi. It does not satisfy RSN-014 inference modification. RSN-022 requires the original model output to remain separate from user modifications. This implementation keeps one panel-local draft copy separate from the read-only original. Persistence and out-of-panel edit records are not implemented. RSN-022 remains Not assessed in the requirement tracker; this local implementation provides partial evidence only. For this draft source revision, the extracted-source checker passed 24 cases/317 assertions across 15 pure-helper test cases, 4 static-wiring test cases, 3 actual-handler test cases exercising four actual handler functions, and 2 actual store-subscriber test cases with in-memory doubles; it does not render React. The strict app noEmit TSC check exited 0 with skipLibCheck. One offline Vite 6.4.6 bundle exited 0 after transforming 2,500 modules in 5.91 seconds; it reported three dynamic-import warnings and one chunk-over-500-KiB warning. Those earlier checks did not render the draft component or exercise it in a browser. Package-lock Vite is 6.4.1 while the pinned image uses 6.4.6; the noted 13-dependency drift and lockfile reproducibility remain unresolved. RSN-011/012 remain partial; RSN-013 remains limited to the original candidate-set lifetime; RSN-014 remains incomplete because the copy is not used in inference; persistence and out-of-panel edit records remain unimplemented. The draft copy is transient panel state. PI-006, full PI-004, checkpoints, continuation, and tool permission changes remain unimplemented/unverified. No requirement status changes.

Traceability remains partial for RSN-001, RSN-002, RSN-004, RSN-006, RSN-008, RSN-009, RSN-020, RSN-026, PI-003, PI-005, PI-009, FV-003, FV-004, and FV-010. RSN-008 lacks Paused, Approved, and Rejected states; RSN-002 lacks full generation parameters, configurable concurrency, and reasoning depth. The visible snapshot omits full Pi context, so PI-004 remains incomplete. PI-006 through PI-008, PI-010/PI-011, teacher transfer, model quality, and full FV-002 remain unverified. See section 21.4 for failure chronology and evidence details.

## 23.3 Feedback and scope management

Establish persistent feedback and training boundaries.

Required results:

- Scope creation and selection.
- Scope permissions.
- Scope isolation.
- Feedback provenance for human and teacher decisions.
- Training example preparation.
- Dataset approval and versioning.

Scope isolation shall exist before shared training operations become available.

## 23.4 Supervised and preference training

Establish local model adaptation with the installed Unsloth framework and Gemma 2B.

Required results:

- LoRA and QLoRA training.
- Supervised training.
- Preference training.
- Scope-specific adapters.
- Training recovery.
- Evaluation.
- Adapter deployment and rollback.

## 23.5 Automated reasoning evaluation

Establish automatic evaluation of reasoning steps and outcomes.

Required results:

- Process reward model training.
- Independent reward model evaluation.
- Automatic branch recommendations.
- Human override.
- Supported reinforcement learning.

## 23.6 Continuous model improvement

Establish controlled automation.

Required results:

- Scheduled training.
- Independent scope policies.
- Automated evaluation.
- Controlled adapter activation.
- Regression protection.
- Versioned deployment and rollback.
- Autonomous teacher-guided training cycles with independent evaluation.
- Teaching limits, recovery, and human takeover.

## 23.7 Initial integration acceptance and deferred engine support

The project shall complete the initial llama.cpp and Unsloth integration before it starts integration of additional engines.

The initial integration shall satisfy these conditions:

- The installed Pi agent loads the extension.
- llama.cpp generates, selects, corrects, and continues student output through the reasoning controller.
- The platform prepares approved scope-specific training data.
- Unsloth trains a compatible Gemma 2B LoRA adapter.
- The platform converts the adapter when necessary and loads it in llama.cpp.
- Independent evaluation, approval, and rollback operate correctly.
- gBench records a base model baseline and a candidate adapter benchmark.
- The platform applies the benchmark acceptance criteria.
- FV-049 through FV-051 and the applicable shared functional scenarios supply actual verification evidence.

The project shall record all unresolved initial integration conditions.

After the project satisfies these conditions, it may implement additional engine integrations under a separate authorized scope of work.

NInfer, TensorFold, vLLM, generic OpenAI-compatible student inference, and alternative training engines remain deferred.

Each additional engine integration shall establish compatible adapter loading, applicable state restoration, measured performance, and functional verification.

The deferral does not remove any requirement for the initial reasoning controller, scoped training, or independent teacher-agent control.

# 24. Release Acceptance Criteria

A production release shall satisfy all mandatory requirements that apply to its declared release scope.

The project shall not claim completion of the full specification until it satisfies all mandatory requirements.

A release shall satisfy these conditions:

1. Applicable functional workflows operate correctly.
2. Applicable security and scope isolation requirements pass verification.
3. The project records actual verification results.
4. The project documents unsupported configurations.
5. The project documents unresolved compatibility conditions.
6. The project satisfies applicable performance acceptance criteria.
7. Adapter activation and rollback operate correctly.
8. Training preserves the original base model.
9. Failed operations do not corrupt persistent data.
10. Documentation describes the released software accurately.
11. The release has no unresolved defects that violate mandatory acceptance conditions.
12. A release that supports autonomous teaching satisfies the applicable teacher control, scope isolation, independent evaluation, and stop conditions.

The project shall identify each deferred requirement explicitly.

The initial release shall use the llama.cpp and Unsloth integration. The project shall apply section 23.7 before it starts other engine integrations.

# 25. Assumptions and Open Technical Conditions

The following conditions require additional investigation or verification.

| Condition | Required investigation |
|---|---|
| Baobab licensing | Confirm redistribution and modification rights. |
| Pi extension compatibility | Verify the selected Pi version and extension interfaces. |
| Partial reasoning continuation | Verify each inference engine and model combination. |
| Inference state restoration | Verify state compatibility and restoration behavior. |
| Cache sharing | Measure actual cache reuse across reasoning branches. |
| Local installed tools | Verify actual Codex, Pi, Bun, Unsloth, and llama.cpp availability and versions on the owner system. |
| Gemma 2B reference model | Identify the exact local model, tokenizer, training files, and compatible inference files. Verify adapter conversion and loading. |
| NInfer adapter support | Deferred under section 23.7. |
| TensorFold adapter support | Deferred under section 23.7. |
| Other engine support | Deferred under section 23.7. |
| Model training compatibility | Verify each selected model architecture. |
| Windows training support | Verify the installed Unsloth environment on the owner system. |
| Multi-GPU training | Verify supported device allocation and memory distribution. |
| Adapter composition | Verify compatibility and behavior with multiple adapters. |
| Long-context adaptation | Measure adapter effects on long-context model performance. |
| Process reward quality | Establish independent evaluation criteria and sufficient evaluation data. |
| Reinforcement learning | Establish hardware requirements and reward function reliability. |
| Performance thresholds | Establish measured baselines and release acceptance limits. |
| gBench compatibility | Verify the local checkout, selected suites, local tokenizer, and llama.cpp endpoint. Upstream documentation does not establish this combination as verified. |
| Benchmark improvement thresholds | Select representative held-out tasks and acceptance thresholds for each applicable scope. |
| Team deployment | Select the authentication and shared storage configuration. |
| External teacher integration | Verify at least one independent agent and its interface capabilities. |
| Teacher model and training rights | Verify provider terms, data transmission permissions, and rights to use generated output for student training. |
| Teacher effectiveness | Measure student improvement on independent tasks. Verify that teacher feedback does not reduce required general capabilities. |

The project shall not represent these conditions as verified until applicable evidence exists.

# 26. Completion Definition

The platform is complete when authorized users can perform the following operations:

1. Generate alternative model reasoning branches through Pi.
2. Examine the reasoning branches in Baobab.
3. Select, correct, or reject individual branches.
4. Continue inference from an approved reasoning checkpoint.
5. Execute authorized agent tools.
6. Record reasoning feedback and execution evidence.
7. Associate approved training data with an independent training scope.
8. Train a compatible scope-specific model adapter.
9. Evaluate the adapter against independent evaluation data.
10. Activate the approved adapter within its authorized scope.
11. Restore an earlier adapter when necessary.
12. Repeat the improvement cycle without modification of the base model.
13. Connect a separate teacher agent to guide student reasoning without continuous human input.
14. Complete an authorized autonomous teaching and scoped adaptation cycle with independent evaluation and human override.

The platform shall provide documented and independently verified functional behavior.

The project shall minimize unnecessary implementation complexity and unnecessary tests without a reduction in correctness, security, or verification quality.

**End of specification**
