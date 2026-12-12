package handler

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestIssueTablePriorityGroupPredicate(t *testing.T) {
	group := resolvedIssueTableGroup{kind: "priority", groupExpr: "i.priority"}
	for _, priority := range validIssuePriorities {
		args := make([]any, 0, 1)
		predicate, ok := group.predicate(httptest.NewRecorder(), "priority:"+priority, func(value any) string {
			args = append(args, value)
			return fmt.Sprintf("$%d", len(args))
		})
		if !ok {
			t.Fatalf("priority %q group key was rejected", priority)
		}
		if predicate != "i.priority = $1::text" || len(args) != 1 || args[0] != priority {
			t.Fatalf("priority %q predicate = %s args=%#v", priority, predicate, args)
		}
	}
	for _, key := range []string{"priority:", "priority:critical", "status:todo", "urgent"} {
		w := httptest.NewRecorder()
		if _, ok := group.predicate(w, key, func(any) string { return "$1" }); ok {
			t.Fatalf("invalid priority group key %q was accepted", key)
		}
		if w.Code != http.StatusBadRequest {
			t.Fatalf("invalid priority group key %q status = %d", key, w.Code)
		}
	}
}

func TestIssueTablePriorityGroupDescriptor(t *testing.T) {
	group := resolvedIssueTableGroup{kind: "priority", groupExpr: "i.priority"}
	descriptor, err := group.descriptor("high", 3, issueTableGroupContext{}, nil)
	if err != nil {
		t.Fatalf("descriptor: %v", err)
	}
	if descriptor.Key != "priority:high" || descriptor.Value.Kind != "priority" ||
		descriptor.Value.Priority != "high" || descriptor.Count != 3 {
		t.Fatalf("unexpected descriptor %#v", descriptor)
	}
	if _, err := group.descriptor("critical", 1, issueTableGroupContext{}, nil); err == nil {
		t.Fatal("unknown priority produced a descriptor")
	}
}

func TestIssueTablePriorityGroupOrdersMostUrgentFirst(t *testing.T) {
	group := resolvedIssueTableGroup{kind: "priority", groupExpr: "i.priority"}
	expression := group.orderExpression(func(any) string { return "$1" })
	previous := -1
	for _, priority := range []string{"urgent", "high", "medium", "low", "none"} {
		marker := fmt.Sprintf("WHEN '%s' THEN ", priority)
		index := strings.Index(expression, marker)
		if index < 0 {
			t.Fatalf("order expression misses %q: %s", priority, expression)
		}
		var rank int
		if _, err := fmt.Sscanf(expression[index+len(marker):], "%d", &rank); err != nil {
			t.Fatalf("order rank for %q: %v", priority, err)
		}
		if rank <= previous {
			t.Fatalf("priority %q ranks %d after %d: %s", priority, rank, previous, expression)
		}
		previous = rank
	}
}

func TestIssueTableCompoundPriorityCellKey(t *testing.T) {
	primary := resolvedIssueTableGroup{kind: "priority", groupExpr: "i.priority"}
	compound := resolvedIssueTableGroup{kind: "compound", primary: &primary}
	key := compoundCellGroupKey("priority:urgent", "in_progress", false)
	args := make([]any, 0, 2)
	predicate, ok := compound.predicate(httptest.NewRecorder(), key, func(value any) string {
		args = append(args, value)
		return fmt.Sprintf("$%d", len(args))
	})
	if !ok {
		t.Fatal("valid compound priority cell key was rejected")
	}
	if !strings.Contains(predicate, "i.priority = $1::text") ||
		!strings.Contains(predicate, "i.status = $2::text") ||
		len(args) != 2 || args[0] != "urgent" || args[1] != "in_progress" {
		t.Fatalf("compound priority cell predicate lost a dimension: %s args=%#v", predicate, args)
	}
}
