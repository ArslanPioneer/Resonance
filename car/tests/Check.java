package app.resonance.drive;

import java.io.*;
import java.nio.*;
import java.nio.channels.*;
import java.nio.file.*;
import java.nio.charset.*;
import java.util.*;

public class Check {
    static void check(boolean ok){ if(!ok)throw new AssertionError(); }
    public static void main(String[] args)throws Exception{
        String sample="PERFORMER \"迪克牛仔\"\r\nTITLE \"咆哮\"\r\nFILE \"A B.wav\" WAVE\r\nTRACK 01 AUDIO\r\nINDEX 01 00:00:00\r\nTRACK 02 AUDIO\r\nINDEX 00 00:01:05\r\nINDEX 01 02:03:74";
        for(String enc:new String[]{"UTF-8","GB18030","Big5","UTF-16"}){
            Cue c=Cue.parse(sample.getBytes(Charset.forName(enc)));
            check(c.files.get(0).cuts.get(1).frame==9299);
            check(c.artist.equals("迪克牛仔"));
        }
        for(String invalid:new String[]{"02:03:75","00:60:00","00:00:00","-1:02:11"}){
            try{ Cue.parse(sample.replace("02:03:74",invalid).getBytes());throw new AssertionError(); }catch(IllegalArgumentException expected){}
        }
        System.out.println("Character sets and invalid timelines OK");
        if(args.length==0)return;
        Path dir=Paths.get(args[0]);
        Cue c=Cue.parse(Files.readAllBytes(dir.resolve("迪克牛仔 - 咆哮.cue")));
        Cue.Disc disc=c.files.get(0);
        int[] toc={0,20040,41172,66107,88957,108535,131372,153367,179590,198070,219420};
        try(FileChannel f=FileChannel.open(dir.resolve(disc.name))){
            Wave w=new Wave(f);
            check(w.frames==219420L*588&&w.rate==44100&&disc.cuts.size()==10);
            for(int n=0;n<10;n++){
                Cue.Cut cut=disc.cuts.get(n);check(cut.frame==toc[n]);
                Wave.Part p=w.new Part(cut.frame,n==9?-1:disc.cuts.get(n+1).frame);
                check(p.size==44+2352L*(toc[n+1]-toc[n]));
                for(long pos:new long[]{44,p.size/2,p.size-8192}){
                    byte[] actual=new byte[8192],expected=new byte[8192];
                    check(p.readAt(pos,actual,0,8192)==8192);
                    check(f.read(ByteBuffer.wrap(expected),w.data+2352L*toc[n]+pos-44)==8192);
                    check(Arrays.equals(actual,expected));
                }
                check(p.readAt(p.size-1,new byte[10],0,10)==1&&p.readAt(p.size,new byte[10],0,10)==-1);
            }
        }
        System.out.println("WAV: all ten TOC offsets, beginnings, midpoints, ends and bounds match original PCM");
    }
}
