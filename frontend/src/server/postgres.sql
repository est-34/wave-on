CREATE TABLE IF NOT EXISTS users (
	id VARCHAR(36) NOT NULL,
	name VARCHAR(100) NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	CHECK (length(trim(name)) > 0)
);
CREATE TABLE IF NOT EXISTS contexts (
	id VARCHAR(36) NOT NULL,
	user_id VARCHAR(36) NOT NULL,
	active_app VARCHAR(100) NOT NULL,
	activity VARCHAR(32) NOT NULL,
	space VARCHAR(100) DEFAULT 'unspecified' NOT NULL,
	device VARCHAR(100) DEFAULT 'laptop' NOT NULL,
	captured_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT ck_context_activity CHECK (activity IN ('presentation','music')),
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_contexts_user_activity ON contexts (user_id, activity);
CREATE TABLE IF NOT EXISTS gesture_patterns (
	id VARCHAR(36) NOT NULL,
	user_id VARCHAR(36) NOT NULL,
	gesture_key VARCHAR(120) NOT NULL,
	gesture_embedding JSON NOT NULL,
	motion_type VARCHAR(50) NOT NULL,
	direction VARCHAR(30) NOT NULL,
	intent VARCHAR(64) NOT NULL,
	context_scope VARCHAR(32) NOT NULL,
	target VARCHAR(100) NOT NULL,
	confidence FLOAT DEFAULT '0.0' NOT NULL,
	observation_count INTEGER DEFAULT '0' NOT NULL,
	positive_feedback_count INTEGER DEFAULT '0' NOT NULL,
	negative_feedback_count INTEGER DEFAULT '0' NOT NULL,
	auto_execute BOOLEAN DEFAULT false NOT NULL,
	status VARCHAR(16) DEFAULT 'CANDIDATE' NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT ck_pattern_confidence CHECK (confidence >= 0 AND confidence <= 1),
	CHECK (positive_feedback_count >= 0),
	CHECK (negative_feedback_count >= 0),
	CONSTRAINT ck_pattern_count CHECK (observation_count >= 0),
	CONSTRAINT ck_pattern_status CHECK (status IN ('CANDIDATE','ACTIVE','REJECTED')),
	CONSTRAINT ck_pattern_context CHECK (context_scope IN ('presentation','music')),
	CONSTRAINT uq_personal_gesture_memory UNIQUE (user_id, gesture_key, context_scope, intent),
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_patterns_memory_lookup ON gesture_patterns (user_id, context_scope, status);
CREATE TABLE IF NOT EXISTS agent_suggestions (
	id VARCHAR(36) NOT NULL,
	user_id VARCHAR(36) NOT NULL,
	gesture_pattern_id VARCHAR(36) NOT NULL,
	suggested_intent VARCHAR(64) NOT NULL,
	modified_intent VARCHAR(64),
	reason TEXT NOT NULL,
	confidence FLOAT NOT NULL,
	status VARCHAR(16) DEFAULT 'PENDING' NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	responded_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	CONSTRAINT ck_suggestion_status CHECK (status IN ('PENDING','ACCEPTED','REJECTED','MODIFIED')),
	CONSTRAINT ck_suggestion_confidence CHECK (confidence >= 0 AND confidence <= 1),
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE,
	FOREIGN KEY(gesture_pattern_id) REFERENCES gesture_patterns (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_suggestions_user_status ON agent_suggestions (user_id, status);
CREATE TABLE IF NOT EXISTS gesture_observations (
	id VARCHAR(36) NOT NULL,
	user_id VARCHAR(36) NOT NULL,
	context_id VARCHAR(36) NOT NULL,
	gesture_key VARCHAR(120) NOT NULL,
	gesture_embedding JSON NOT NULL,
	motion_type VARCHAR(50) NOT NULL,
	direction VARCHAR(30) DEFAULT 'none' NOT NULL,
	duration_ms INTEGER NOT NULL,
	speed FLOAT,
	amplitude FLOAT,
	frame_stored BOOLEAN DEFAULT false NOT NULL,
	detected_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT ck_observation_duration CHECK (duration_ms >= 0),
	CONSTRAINT ck_raw_frame_never_stored CHECK (frame_stored = false),
	CONSTRAINT ck_observation_features_paired CHECK ((speed IS NULL) = (amplitude IS NULL)),
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE,
	FOREIGN KEY(context_id) REFERENCES contexts (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_observations_detected_at ON gesture_observations (detected_at);
CREATE INDEX IF NOT EXISTS ix_observations_user_gesture ON gesture_observations (user_id, gesture_key);
CREATE TABLE IF NOT EXISTS actions (
	id VARCHAR(36) NOT NULL,
	user_id VARCHAR(36) NOT NULL,
	observation_id VARCHAR(36) NOT NULL,
	action_type VARCHAR(64) NOT NULL,
	target VARCHAR(100) NOT NULL,
	parameters JSON DEFAULT '{}' NOT NULL,
	executed_by VARCHAR(16) DEFAULT 'USER' NOT NULL,
	executed_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT ck_action_executor CHECK (executed_by IN ('USER','AGENT')),
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE,
	UNIQUE (observation_id),
	FOREIGN KEY(observation_id) REFERENCES gesture_observations (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_actions_user_type ON actions (user_id, action_type);
CREATE TABLE IF NOT EXISTS executions (
	id VARCHAR(36) NOT NULL,
	user_id VARCHAR(36) NOT NULL,
	gesture_pattern_id VARCHAR(36) NOT NULL,
	observation_id VARCHAR(36) NOT NULL,
	intent VARCHAR(64) NOT NULL,
	target VARCHAR(100) NOT NULL,
	parameters JSON DEFAULT '{}' NOT NULL,
	confidence FLOAT NOT NULL,
	execution_mode VARCHAR(16) DEFAULT 'DRY_RUN' NOT NULL,
	status VARCHAR(16) NOT NULL,
	error_message TEXT,
	executed_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT ck_execution_confidence CHECK (confidence >= 0 AND confidence <= 1),
	CONSTRAINT ck_execution_mode CHECK (execution_mode IN ('DRY_RUN','OS')),
	CONSTRAINT ck_execution_status CHECK (status IN ('SIMULATED','SUCCEEDED','FAILED')),
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE,
	FOREIGN KEY(gesture_pattern_id) REFERENCES gesture_patterns (id) ON DELETE CASCADE,
	FOREIGN KEY(observation_id) REFERENCES gesture_observations (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_executions_user_time ON executions (user_id, executed_at);
CREATE TABLE IF NOT EXISTS feedback (
	id VARCHAR(36) NOT NULL,
	user_id VARCHAR(36) NOT NULL,
	gesture_pattern_id VARCHAR(36) NOT NULL,
	execution_id VARCHAR(36) NOT NULL,
	feedback_type VARCHAR(32) NOT NULL,
	corrected_intent VARCHAR(64),
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT ck_feedback_type CHECK (feedback_type IN ('CORRECT','WRONG_ACTION','ACCIDENTAL_GESTURE','IGNORE')),
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE,
	FOREIGN KEY(gesture_pattern_id) REFERENCES gesture_patterns (id) ON DELETE CASCADE,
	UNIQUE (execution_id),
	FOREIGN KEY(execution_id) REFERENCES executions (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_feedback_pattern_time ON feedback (gesture_pattern_id, created_at);
