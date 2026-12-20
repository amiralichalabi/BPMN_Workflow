using System.Xml.Linq;

namespace BpmnStudio;

// ---- the structure of a workflow, as read from its BPMN file (what an outside system needs to route work) ----
public record FlowSummary(string Id, string Name, string? Condition, bool IsDefault);
public record GatewayRef(string Id, string Type, string Name);
public record PathStep(GatewayRef Gateway, FlowSummary Flow);
public record StepSummary(string Id, string Type, string Kind, string Name, string? Lane, string? Pool, string Documentation, string? EventDefinition);

public class NextStep
{
    public StepSummary Step { get; init; } = null!;
    public FlowSummary? Via { get; init; }                // the flow that enters this step
    public List<PathStep> Path { get; } = [];             // decisions taken on the way (gateway + chosen flow, with its condition)
    public bool Loop { get; init; }
    public string Mode { get; set; } = "direct";          // direct | exclusive | parallel | inclusive (nearest gateway)
}
public record BoundaryNext(StepSummary Event, List<NextStep> Next);
public record NextResult(StepSummary Step, bool IsEnd, List<NextStep> Next, List<BoundaryNext> Boundary);
public record StartResult(StepSummary Start, List<NextStep> First);

public class ModelNode
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public string Kind { get; set; } = "";                // task | subprocess | event | gateway
    public string Name { get; set; } = "";
    public string Documentation { get; set; } = "";
    public string Process { get; set; } = "";
    public string? Pool { get; set; }
    public string? Lane { get; set; }
    public string? LaneId { get; set; }
    public string? Parent { get; set; }
    public bool IsStart { get; set; }
    public bool IsEnd { get; set; }
    public string? EventDefinition { get; set; }
    public string? AttachedTo { get; set; }
    public string? Default { get; set; }
    public List<string> Outgoing { get; } = [];
    public List<string> Incoming { get; } = [];
}

public class ModelFlow
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "sequence";        // sequence | message
    public string Name { get; set; } = "";
    public string Source { get; set; } = "";
    public string Target { get; set; } = "";
    public string? Condition { get; set; }
    public bool IsDefault { get; set; }
}

public class WorkflowModel
{
    public Dictionary<string, ModelNode> Nodes { get; } = new();
    public Dictionary<string, ModelFlow> Flows { get; } = new();
}

public static class WorkflowModelBuilder
{
    static readonly XNamespace M = "http://www.omg.org/spec/BPMN/20100524/MODEL";
    static readonly HashSet<string> Tasks = ["task", "userTask", "serviceTask", "manualTask", "scriptTask", "businessRuleTask", "sendTask", "receiveTask", "callActivity"];
    static readonly HashSet<string> Subs = ["subProcess", "transaction", "adHocSubProcess"];
    static readonly HashSet<string> Events = ["startEvent", "endEvent", "intermediateCatchEvent", "intermediateThrowEvent", "boundaryEvent"];
    static readonly HashSet<string> Gates = ["exclusiveGateway", "parallelGateway", "inclusiveGateway", "eventBasedGateway", "complexGateway"];
    const int MaxNodes = 5000;

    static string? KindOf(string t) => Tasks.Contains(t) ? "task" : Subs.Contains(t) ? "subprocess" : Events.Contains(t) ? "event" : Gates.Contains(t) ? "gateway" : null;
    static string Text(XElement? e) => e is null ? "" : e.Value.Trim();

    public static WorkflowModel Build(string xml)
    {
        var root = XmlGuard.Load(xml).Root ?? throw new InvalidOperationException("empty document");
        var model = new WorkflowModel();
        var pools = new Dictionary<string, string>();
        foreach (var p in root.Descendants(M + "participant"))
            if ((string?)p.Attribute("processRef") is { } pr) pools[pr] = (string?)p.Attribute("name") ?? "";

        foreach (var proc in root.Descendants(M + "process"))
        {
            var pid = (string?)proc.Attribute("id") ?? "";
            var lanes = new Dictionary<string, (string Id, string Name)>();
            void WalkLanes(XElement laneSet)
            {
                foreach (var lane in laneSet.Elements(M + "lane"))
                {
                    var lid = (string?)lane.Attribute("id") ?? ""; var lname = (string?)lane.Attribute("name") ?? "";
                    foreach (var r in lane.Elements(M + "flowNodeRef")) lanes[r.Value.Trim()] = (lid, lname);   // a nested lane (visited later) wins
                    foreach (var child in lane.Elements(M + "childLaneSet")) WalkLanes(child);
                }
            }
            foreach (var ls in proc.Elements(M + "laneSet")) WalkLanes(ls);

            void Walk(XElement parent, string? parentId)
            {
                foreach (var e in parent.Elements())
                {
                    if (e.Name.Namespace != M) continue;
                    var type = e.Name.LocalName;
                    var id = (string?)e.Attribute("id");
                    if (id is null) continue;
                    if (type == "sequenceFlow")
                    {
                        model.Flows[id] = new ModelFlow
                        {
                            Id = id, Type = "sequence", Name = (string?)e.Attribute("name") ?? "",
                            Source = (string?)e.Attribute("sourceRef") ?? "", Target = (string?)e.Attribute("targetRef") ?? "",
                            Condition = e.Element(M + "conditionExpression") is { } c ? c.Value.Trim() : null
                        };
                        continue;
                    }
                    var kind = KindOf(type);
                    if (kind is null || model.Nodes.Count >= MaxNodes) continue;
                    var def = e.Elements().Where(x => x.Name.Namespace == M && x.Name.LocalName.EndsWith("EventDefinition"))
                        .Select(x => x.Name.LocalName.Replace("EventDefinition", "").ToLowerInvariant()).FirstOrDefault();
                    var node = new ModelNode
                    {
                        Id = id, Type = type, Kind = kind, Name = (string?)e.Attribute("name") ?? "", Documentation = Text(e.Element(M + "documentation")),
                        Process = pid, Pool = pools.TryGetValue(pid, out var pn) ? pn : null, Parent = parentId,
                        IsStart = type == "startEvent" && parentId is null, IsEnd = type == "endEvent",
                        EventDefinition = def, AttachedTo = (string?)e.Attribute("attachedToRef"), Default = (string?)e.Attribute("default")
                    };
                    if (lanes.TryGetValue(id, out var ln)) { node.Lane = ln.Name; node.LaneId = ln.Id; }
                    model.Nodes[id] = node;
                    if (kind == "subprocess") Walk(e, id);
                }
            }
            Walk(proc, null);
        }

        foreach (var mf in root.Descendants(M + "messageFlow"))
            if ((string?)mf.Attribute("id") is { } mid)
                model.Flows[mid] = new ModelFlow { Id = mid, Type = "message", Name = (string?)mf.Attribute("name") ?? "", Source = (string?)mf.Attribute("sourceRef") ?? "", Target = (string?)mf.Attribute("targetRef") ?? "" };

        foreach (var f in model.Flows.Values.Where(f => f.Type == "sequence"))
        {
            if (model.Nodes.TryGetValue(f.Source, out var s)) s.Outgoing.Add(f.Id);
            if (model.Nodes.TryGetValue(f.Target, out var t)) t.Incoming.Add(f.Id);
        }
        foreach (var n in model.Nodes.Values)
        {
            if (n.Default is { } d && model.Flows.TryGetValue(d, out var df)) df.IsDefault = true;
            var p = n; var guard = 0;                                   // a task inside a sub-process inherits the sub-process' lane
            while (p.Lane is null && p.Parent is { } par && model.Nodes.TryGetValue(par, out var pn2) && guard++ < 20) { p = pn2; if (p.Lane is not null) { n.Lane = p.Lane; n.LaneId = p.LaneId; } }
        }
        return model;
    }

    static StepSummary Summ(ModelNode n) => new(n.Id, n.Type, n.Kind, n.Name, n.Lane, n.Pool, n.Documentation, n.EventDefinition);
    static FlowSummary Fs(ModelFlow f) => new(f.Id, f.Name, f.Condition, f.IsDefault);
    // gateways and "empty" intermediate events are passed through; tasks, sub-processes, end events and waiting events are where work happens
    static bool Passthrough(ModelNode n) => n.Kind == "gateway" || (n.Type is "intermediateCatchEvent" or "intermediateThrowEvent" && n.EventDefinition is null);

    static List<NextStep> Reach(WorkflowModel m, ModelNode? t, HashSet<string> seen, ModelFlow via)
    {
        if (t is null) return [];
        if (seen.Contains(t.Id)) return [new NextStep { Step = Summ(t), Via = Fs(via), Loop = true }];
        if (!Passthrough(t)) return [new NextStep { Step = Summ(t), Via = Fs(via) }];
        var split = t.Kind == "gateway" && t.Outgoing.Count > 1;       // only a split is a decision; a join/merge is not
        var seen2 = new HashSet<string>(seen) { t.Id };
        var result = new List<NextStep>();
        foreach (var gid in t.Outgoing)
        {
            var g = m.Flows[gid];
            m.Nodes.TryGetValue(g.Target, out var target);
            foreach (var r in Reach(m, target, seen2, g))
            {
                if (split) r.Path.Insert(0, new PathStep(new GatewayRef(t.Id, t.Type, t.Name), Fs(g)));
                result.Add(r);
            }
        }
        return result;
    }

    static List<NextStep> Actionable(WorkflowModel m, ModelNode node)
    {
        var seen = new HashSet<string> { node.Id };
        var all = new List<NextStep>();
        foreach (var fid in node.Outgoing)
        {
            var f = m.Flows[fid];
            m.Nodes.TryGetValue(f.Target, out var t);
            all.AddRange(Reach(m, t, seen, f));
        }
        foreach (var r in all) r.Mode = r.Path.Count > 0 ? r.Path[^1].Gateway.Type.Replace("Gateway", "") : "direct";
        return all;
    }

    public static NextResult Next(WorkflowModel m, ModelNode node) =>
        new(Summ(node), node.IsEnd || node.Outgoing.Count == 0, Actionable(m, node),
            m.Nodes.Values.Where(b => b.AttachedTo == node.Id).Select(b => new BoundaryNext(Summ(b), Actionable(m, b))).ToList());

    public static List<StartResult> Start(WorkflowModel m) =>
        m.Nodes.Values.Where(n => n.IsStart).Select(n => new StartResult(Summ(n), Actionable(m, n))).ToList();

    public static object Describe(WorkflowModel m) => new { nodes = m.Nodes.Values.ToList(), flows = m.Flows.Values.ToList() };
}
