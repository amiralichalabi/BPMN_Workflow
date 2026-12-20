// A small BPMN file with Persian and English labels, used by the browser tests.
export const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="D" targetNamespace="http://x">
  <bpmn:process id="P" isExecutable="false">
    <bpmn:startEvent id="S" name="شروع"><bpmn:outgoing>F1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:userTask id="T1" name="بررسی درخواست توسط مدیر مستقیم"><bpmn:incoming>F1</bpmn:incoming><bpmn:outgoing>F2</bpmn:outgoing></bpmn:userTask>
    <bpmn:exclusiveGateway id="G" name="تأیید شد؟"><bpmn:incoming>F2</bpmn:incoming><bpmn:outgoing>F3</bpmn:outgoing></bpmn:exclusiveGateway>
    <bpmn:task id="T2" name="Send notification"><bpmn:incoming>F3</bpmn:incoming><bpmn:outgoing>F4</bpmn:outgoing></bpmn:task>
    <bpmn:endEvent id="E" name="پایان"><bpmn:incoming>F4</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="T1"/><bpmn:sequenceFlow id="F2" sourceRef="T1" targetRef="G"/>
    <bpmn:sequenceFlow id="F3" sourceRef="G" targetRef="T2"/><bpmn:sequenceFlow id="F4" sourceRef="T2" targetRef="E"/>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">
    <bpmndi:BPMNShape id="S_di" bpmnElement="S"><dc:Bounds x="152" y="102" width="36" height="36"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="T1_di" bpmnElement="T1"><dc:Bounds x="240" y="80" width="120" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="G_di" bpmnElement="G" isMarkerVisible="true"><dc:Bounds x="415" y="95" width="50" height="50"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="T2_di" bpmnElement="T2"><dc:Bounds x="520" y="80" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="E_di" bpmnElement="E"><dc:Bounds x="682" y="102" width="36" height="36"/></bpmndi:BPMNShape>
    <bpmndi:BPMNEdge id="F1_di" bpmnElement="F1"><di:waypoint x="188" y="120"/><di:waypoint x="240" y="120"/></bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="F2_di" bpmnElement="F2"><di:waypoint x="360" y="120"/><di:waypoint x="415" y="120"/></bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="F3_di" bpmnElement="F3"><di:waypoint x="465" y="120"/><di:waypoint x="520" y="120"/></bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="F4_di" bpmnElement="F4"><di:waypoint x="620" y="120"/><di:waypoint x="682" y="120"/></bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;


// A diagram header (title box + Author / Version / Description) and a milestone, as saved by the studio.
export const HEADER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:studio="http://bpmn-studio.local/schema" id="D2" targetNamespace="http://x">
  <bpmn:process id="P2" isExecutable="false">
    <bpmn:task id="T" name="فعالیت"/>
    <bpmn:textAnnotation id="H"><bpmn:extensionElements><studio:header title="Diagram 1" author="Amirali.Chalabi" version="1.0" description="" dir="ltr"/></bpmn:extensionElements><bpmn:text>Diagram 1</bpmn:text></bpmn:textAnnotation>
    <bpmn:textAnnotation id="M"><bpmn:extensionElements><studio:milestone/></bpmn:extensionElements><bpmn:text>مایل‌استون ۱</bpmn:text></bpmn:textAnnotation>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BD2"><bpmndi:BPMNPlane id="BP2" bpmnElement="P2">
    <bpmndi:BPMNShape id="H_di" bpmnElement="H"><dc:Bounds x="40" y="30" width="380" height="190"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="M_di" bpmnElement="M"><dc:Bounds x="460" y="30" width="300" height="400"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="T_di" bpmnElement="T"><dc:Bounds x="520" y="140" width="100" height="80"/></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;

// Events and gateways with names, on purpose too small for their text (36 / 50 px): the renderer must shrink the text to fit.
export const EVENTS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="D3" targetNamespace="http://x">
  <bpmn:process id="P3" isExecutable="false">
    <bpmn:startEvent id="S" name="شروع فرایند"/>
    <bpmn:exclusiveGateway id="G" name="آیا درخواست مورد تأیید قرار گرفت؟"/>
    <bpmn:intermediateCatchEvent id="I" name="دریافت پیام از مشتری"><bpmn:messageEventDefinition/></bpmn:intermediateCatchEvent>
    <bpmn:endEvent id="E" name="پایان"/>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BD3"><bpmndi:BPMNPlane id="BP3" bpmnElement="P3">
    <bpmndi:BPMNShape id="S_di" bpmnElement="S"><dc:Bounds x="100" y="100" width="36" height="36"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="G_di" bpmnElement="G" isMarkerVisible="true"><dc:Bounds x="220" y="94" width="50" height="50"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="I_di" bpmnElement="I"><dc:Bounds x="340" y="100" width="36" height="36"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="E_di" bpmnElement="E"><dc:Bounds x="460" y="100" width="36" height="36"/></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;

// A workflow with a pool and lanes: the poster must name the lane as the responsible party.
export const LANE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="D4" targetNamespace="http://x">
  <bpmn:collaboration id="C"><bpmn:participant id="Pool" name="فرایند مرخصی" processRef="P4"/></bpmn:collaboration>
  <bpmn:process id="P4" isExecutable="false">
    <bpmn:laneSet id="LS"><bpmn:lane id="L1" name="کارمند"><bpmn:flowNodeRef>S</bpmn:flowNodeRef></bpmn:lane><bpmn:lane id="L2" name="مدیر مستقیم"><bpmn:flowNodeRef>T1</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet>
    <bpmn:startEvent id="S" name="شروع"/><bpmn:userTask id="T1" name="تأیید مدیر"/>
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="T1"/>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BD4"><bpmndi:BPMNPlane id="BP4" bpmnElement="C">
    <bpmndi:BPMNShape id="Pool_di" bpmnElement="Pool" isHorizontal="true"><dc:Bounds x="20" y="20" width="500" height="260"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="L1_di" bpmnElement="L1" isHorizontal="true"><dc:Bounds x="50" y="20" width="470" height="130"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="L2_di" bpmnElement="L2" isHorizontal="true"><dc:Bounds x="50" y="150" width="470" height="130"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="S_di" bpmnElement="S"><dc:Bounds x="100" y="70" width="36" height="36"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="T1_di" bpmnElement="T1"><dc:Bounds x="200" y="190" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNEdge id="F1_di" bpmnElement="F1"><di:waypoint xmlns:di="http://www.omg.org/spec/DD/20100524/DI" x="118" y="106"/><di:waypoint xmlns:di="http://www.omg.org/spec/DD/20100524/DI" x="118" y="230"/><di:waypoint xmlns:di="http://www.omg.org/spec/DD/20100524/DI" x="200" y="230"/></bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
