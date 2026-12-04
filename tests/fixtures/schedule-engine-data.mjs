export const u=n=>"00000000-0000-0000-0000-"+n.toString(16).padStart(12,"0");
export const P=u(1),I=u(2),J=u(3),T=u(4),T2=u(5),R=u(6),R2=u(7),S=u(8),Y=u(9),C=u(10),C2=u(11),C3=u(12),REQ=u(40),SRC=u(90);
export const day="2030-02-04"; // Monday KST
export const slot=(a={})=>({id:S,itemId:I,planId:P,weekday:1,startMinute:1020,endMinute:1080,teacherId:T,classroomId:R,sourceSlotId:null,...a});
export const catalog=()=>({teachers:[{id:T,isVisible:true,subjects:["영어팀"]},{id:T2,isVisible:true,subjects:[]}],classrooms:[{id:R,isVisible:true,subjects:["영어","과학"]},{id:R2,isVisible:true,subjects:["영어"]}]});
const peer=(a={})=>slot({itemId:J,id:Y,...a});
export const data=(after=[slot()],peers=[],before=[],c=catalog())=>({planId:P,itemId:I,subject:"영어",beforeSlots:before,afterSlots:after,peerSlots:peers,catalogs:c});
export const presetCases=[
 ["free",data(),"ok"],["same-teacher",data([slot()],[peer({classroomId:R2})]),"conflict"],
 ["same-room",data([slot()],[peer({teacherId:T2})]),"conflict"],["both",data([slot()],[peer()]),"conflict"],
 ["same-item-different-resources",data([slot(),slot({id:Y,teacherId:T2,classroomId:R2})]),"conflict"],
 ["adjacent",data([slot()],[peer({startMinute:1080,endMinute:1140})]),"ok"],
 ["one-minute",data([slot()],[peer({startMinute:1079,endMinute:1140})]),"conflict"],
 ["different-day",data([slot()],[peer({weekday:2})]),"ok"],["hidden",data([slot()],[],[],{...catalog(),teachers:[{id:T,isVisible:false,subjects:["영어"]}]}),"invalid"],
 ["room-alias-not-accepted",data([slot()],[],[],{...catalog(),classrooms:[{id:R,isVisible:true,subjects:["영어팀"]}]}),"invalid"],
 ["wrong-subject",data([slot()],[],[],{...catalog(),teachers:[{id:T,isVisible:true,subjects:["수학팀"]}]}),"invalid"],
 ["mixed-teacher-team",data([slot()],[],[],{...catalog(),teachers:[{id:T,isVisible:true,subjects:["영어팀","조교팀"]}]}),"ok"],
 ["other-teacher-team-only",data([slot()],[],[],{...catalog(),teachers:[{id:T,isVisible:true,subjects:["조교팀"]}]}),"invalid"],
 ["mixed-room-team",data([slot()],[],[],{...catalog(),classrooms:[{id:R,isVisible:true,subjects:["영어","교육지원"]}]}),"ok"],
 ["other-room-team-only",data([slot()],[],[],{...catalog(),classrooms:[{id:R,isVisible:true,subjects:["교육지원"]}]}),"invalid"],
 ["no-room-catalog",data([slot()],[],[],{...catalog(),classrooms:[]}),"invalid"],
 ["unchanged-hidden-conflict",data([slot()],[peer()],[slot()],{teachers:[],classrooms:[]}),"ok"],
 ["empty-removal",data([],[],[slot()]),"ok"],["same-id-other-item",data([slot()],[peer({id:S})]),"invalid"],
 ["bad-source",data([slot({sourceSlotId:SRC})]),"invalid"],
 ["stored-source-stays",data([slot({sourceSlotId:SRC,startMinute:1021})],[],[slot({sourceSlotId:SRC})]),"ok"],
 ["midnight-end",data([slot({startMinute:1380,endMinute:1440})],[peer()]),"ok"],
 ["invalid-cap",data([slot({endMinute:1441})]),"invalid"],["duplicate-input",data([slot(),slot()]),"invalid"],
 ["wrong-plan",data([slot({planId:u(600)})]),"invalid"],["wrong-item",data([slot({itemId:J})]),"invalid"],
 ["applied-peer-included",data([slot()],[peer({teacherId:T2})]),"conflict"]
];
export const week=(v={})=>({id:S,sourceSlotId:SRC,classId:C,subject:"영어",weekday:1,startMinute:1020,endMinute:1080,teacherId:T,classroomId:R,...v});
export const ses=(v={})=>({id:u(200),sourceSlotId:null,classId:C2,subject:"영어",date:day,startMinute:1040,endMinute:1100,teacherId:T,classroomId:R,state:"exception",inheritedWeeklySlotId:null,overriddenWeeklySlotId:null,...v});
export const block=(v={})=>({kind:"unresolved",id:u(220),classId:C2,subject:"영어",date:null,weekday:1,startMinute:1030,endMinute:1050,teacherId:null,classroomId:null,scope:"all",resourceId:null,...v});
export const makeup=(v={})=>({id:u(230),classId:C2,subject:"영어",date:day,startMinute:1040,endMinute:1100,classroomId:R,requestId:REQ,source:"request",status:"approval_pending",provenSlotId:null,...v});
export const op=(v={})=>({version:1,scope:{mode:"operating",asOfDate:day,dates:[day],subject:"영어",changedSlotIds:[S],currentRequestId:null,complete:true},slots:[week()],sessions:[],occupancies:[],catalogs:catalog(),makeups:[],...v});
export const dateCases = [
 ["weekly+dated",op({sessions:[ses()]})], ["adjacent",op({sessions:[ses({startMinute:1080})]})],
 ["other-class-same-source-adds",op({sessions:[ses({sourceSlotId:SRC})]})],
 ["override-via-source",op({sessions:[ses({classId:C,sourceSlotId:SRC}),ses({id:u(201),classId:C3})]})],
 ["explicit-legacy-override",op({sessions:[ses({classId:C,overriddenWeeklySlotId:S}),ses({id:u(201),classId:C3})]})],
 ["skipped",op({sessions:[ses({classId:C,state:"skipped",sourceSlotId:SRC}),ses({id:u(201),classId:C3})]})],
 ["tbd-inherited",op({sessions:[ses({classId:C,state:"tbd",inheritedWeeklySlotId:S}),ses({id:u(201),classId:C3})]})],
 ["historical-no-weekly",op({scope:{...op().scope,asOfDate:"2030-02-05"},sessions:[ses()]})],
 ["inherited-native-not-double",op({sessions:[ses({classId:C,state:"active",inheritedWeeklySlotId:S}),ses({id:u(201),classId:C3})]})],
 ["source-less-additive",op({sessions:[ses({classId:C,teacherId:T2})]})],
 ["only-teacher-unassigned",op({slots:[week({classroomId:null})],sessions:[ses({classroomId:null})]})],
 ["cross-subject-shared-room",op({sessions:[ses({subject:"과학",teacherId:T2})]})],
 ["one-minute",op({sessions:[ses({startMinute:1079,endMinute:1110})]})],
 ["other-weekday",op({slots:[week(),week({id:Y,classId:C2,sourceSlotId:u(900),weekday:2})]})],
 ["future-no-conflict",op({slots:[week(),week({id:Y,classId:C2,sourceSlotId:u(891),startMinute:1101,endMinute:1190})]})]
];
export const blockerCases=[block(),block({weekday:2}),block({startMinute:1080,endMinute:1180}),block({startMinute:null}),block({scope:"resource",resourceId:T}),
 block({scope:"resource",resourceId:R}),block({scope:"resource",resourceId:null}),block({scope:"resource",resourceId:R2}),
 block({teacherId:T2,classroomId:R2}),block({teacherId:T2,classroomId:R}),block({teacherId:null,classroomId:R2})];
