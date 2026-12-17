source_filename = "test"
target datalayout = "e-m:e-p:64:64-i64:64-f80:128-n8:16:32:64-S128"

@global_var_403fe0 = local_unnamed_addr global i64 0
@global_var_402004 = constant [3 x i8] c"OK\00"
@global_var_402007 = constant [5 x i8] c"Nope\00"
@global_var_404018 = local_unnamed_addr global i8 0

define i32 @checksum(i8* %s) local_unnamed_addr {
dec_label_pc_401136:
  %storemerge.lcssa.reg2mem = alloca i32, !insn.addr !0
  %stack_var_-32.02.reg2mem = alloca i8*, !insn.addr !0
  %storemerge3.reg2mem = alloca i32, !insn.addr !0
  %.reg2mem = alloca i8, !insn.addr !0
  %0 = load i8, i8* %s, align 1, !insn.addr !1
  %1 = icmp eq i8 %0, 0, !insn.addr !2
  %2 = icmp eq i1 %1, false, !insn.addr !3
  store i8 %0, i8* %.reg2mem, !insn.addr !3
  store i32 5381, i32* %storemerge3.reg2mem, !insn.addr !3
  store i8* %s, i8** %stack_var_-32.02.reg2mem, !insn.addr !3
  store i32 5381, i32* %storemerge.lcssa.reg2mem, !insn.addr !3
  br i1 %2, label %dec_label_pc_40114b, label %dec_label_pc_40117b, !insn.addr !3

dec_label_pc_40114b:                              ; preds = %dec_label_pc_401136, %dec_label_pc_40114b
  %stack_var_-32.02.reload = load i8*, i8** %stack_var_-32.02.reg2mem
  %storemerge3.reload = load i32, i32* %storemerge3.reg2mem
  %.reload = load i8, i8* %.reg2mem
  %3 = mul i32 %storemerge3.reload, 33, !insn.addr !4
  %4 = ptrtoint i8* %stack_var_-32.02.reload to i64, !insn.addr !5
  %5 = add i64 %4, 1, !insn.addr !6
  %6 = inttoptr i64 %5 to i8*, !insn.addr !7
  %7 = zext i8 %.reload to i32, !insn.addr !8
  %8 = xor i32 %3, %7, !insn.addr !8
  %9 = load i8, i8* %6, align 1, !insn.addr !1
  %10 = icmp eq i8 %9, 0, !insn.addr !2
  %11 = icmp eq i1 %10, false, !insn.addr !3
  store i8 %9, i8* %.reg2mem, !insn.addr !3
  store i32 %8, i32* %storemerge3.reg2mem, !insn.addr !3
  store i8* %6, i8** %stack_var_-32.02.reg2mem, !insn.addr !3
  store i32 %8, i32* %storemerge.lcssa.reg2mem, !insn.addr !3
  br i1 %11, label %dec_label_pc_40114b, label %dec_label_pc_40117b, !insn.addr !3

dec_label_pc_40117b:                              ; preds = %dec_label_pc_40114b, %dec_label_pc_401136
  %storemerge.lcssa.reload = load i32, i32* %storemerge.lcssa.reg2mem
  ret i32 %storemerge.lcssa.reload, !insn.addr !9

; uselistorder directives
  uselistorder i8* %.reg2mem, { 2, 0, 1 }
  uselistorder i32* %storemerge3.reg2mem, { 2, 0, 1 }
  uselistorder i8** %stack_var_-32.02.reg2mem, { 2, 0, 1 }
  uselistorder i1 false, { 1, 0 }
  uselistorder i8 0, { 2, 0, 1 }
  uselistorder i32 1, { 3, 2, 1, 0 }
  uselistorder label %dec_label_pc_40114b, { 1, 0 }
}

define i32 @verify(i8* %s) local_unnamed_addr {
dec_label_pc_401180:
  %0 = call i32 @checksum(i8* %s), !insn.addr !10
  %1 = icmp eq i32 %0, 439041101, !insn.addr !11
  %2 = zext i1 %1 to i32, !insn.addr !12
  ret i32 %2, !insn.addr !12
}

define i32 @main(i32 %argc, i8** %argv) local_unnamed_addr {
dec_label_pc_4011a9:
  %0 = icmp slt i32 %argc, 2, !insn.addr !13
  br i1 %0, label %dec_label_pc_4011ea, label %dec_label_pc_4011c2, !insn.addr !13

dec_label_pc_4011c2:                              ; preds = %dec_label_pc_4011a9
  %1 = ptrtoint i8** %argv to i64, !insn.addr !14
  %2 = add i64 %1, 8, !insn.addr !15
  %3 = inttoptr i64 %2 to i64*, !insn.addr !16
  %4 = load i64, i64* %3, align 8, !insn.addr !16
  %5 = inttoptr i64 %4 to i8*, !insn.addr !17
  %6 = call i32 @verify(i8* %5), !insn.addr !17
  %7 = icmp eq i32 %6, 0, !insn.addr !18
  br i1 %7, label %dec_label_pc_4011ea, label %dec_label_pc_4011d9, !insn.addr !19

dec_label_pc_4011d9:                              ; preds = %dec_label_pc_4011c2
  %8 = call i32 @puts(i8* getelementptr inbounds ([3 x i8], [3 x i8]* @global_var_402004, i64 0, i64 0)), !insn.addr !20
  br label %dec_label_pc_4011f9, !insn.addr !21

dec_label_pc_4011ea:                              ; preds = %dec_label_pc_4011c2, %dec_label_pc_4011a9
  %9 = call i32 @puts(i8* getelementptr inbounds ([5 x i8], [5 x i8]* @global_var_402007, i64 0, i64 0)), !insn.addr !22
  br label %dec_label_pc_4011f9, !insn.addr !22

dec_label_pc_4011f9:                              ; preds = %dec_label_pc_4011ea, %dec_label_pc_4011d9
  ret i32 0, !insn.addr !23

; uselistorder directives
  uselistorder i32 (i8*)* @puts, { 1, 0 }
}

declare i32 @puts(i8*) local_unnamed_addr

!0 = !{i64 4198710}
!1 = !{i64 4198772}
!2 = !{i64 4198775}
!3 = !{i64 4198777}
!4 = !{i64 4198742}
!5 = !{i64 4198745}
!6 = !{i64 4198749}
!7 = !{i64 4198753}
!8 = !{i64 4198763}
!9 = !{i64 4198783}
!10 = !{i64 4198807}
!11 = !{i64 4198812}
!12 = !{i64 4198824}
!13 = !{i64 4198848}
!14 = !{i64 4198850}
!15 = !{i64 4198854}
!16 = !{i64 4198858}
!17 = !{i64 4198864}
!18 = !{i64 4198869}
!19 = !{i64 4198871}
!20 = !{i64 4198883}
!21 = !{i64 4198888}
!22 = !{i64 4198900}
!23 = !{i64 4198911}
