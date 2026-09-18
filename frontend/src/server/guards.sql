CREATE TRIGGER IF NOT EXISTS guard_context_activity_insert
       BEFORE INSERT ON contexts
       WHEN NEW.activity NOT IN ('presentation','music')
       BEGIN SELECT RAISE(ABORT, 'activity is not supported'); END;
CREATE TRIGGER IF NOT EXISTS guard_context_activity_update
       BEFORE UPDATE OF activity ON contexts
       WHEN NEW.activity NOT IN ('presentation','music')
       BEGIN SELECT RAISE(ABORT, 'activity is not supported'); END;
CREATE TRIGGER IF NOT EXISTS guard_pattern_context_insert
       BEFORE INSERT ON gesture_patterns
       WHEN NEW.context_scope NOT IN ('presentation','music')
       BEGIN SELECT RAISE(ABORT, 'context_scope is not supported'); END;
CREATE TRIGGER IF NOT EXISTS guard_pattern_context_update
       BEFORE UPDATE OF context_scope ON gesture_patterns
       WHEN NEW.context_scope NOT IN ('presentation','music')
       BEGIN SELECT RAISE(ABORT, 'context_scope is not supported'); END;
CREATE TRIGGER IF NOT EXISTS guard_feedback_execution_insert
       BEFORE INSERT ON feedback
       WHEN EXISTS (SELECT 1 FROM feedback WHERE execution_id = NEW.execution_id)
       BEGIN SELECT RAISE(ABORT, 'feedback already exists for this execution'); END;
CREATE TRIGGER IF NOT EXISTS guard_feedback_execution_update
       BEFORE UPDATE OF execution_id ON feedback
       WHEN EXISTS (
           SELECT 1 FROM feedback
           WHERE execution_id = NEW.execution_id AND id != OLD.id
       )
       BEGIN SELECT RAISE(ABORT, 'feedback already exists for this execution'); END;
